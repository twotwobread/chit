package storage

import (
	"context"
	"errors"
	"os"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/twotwobread/i-um/apps/api/internal/trip"
)

// Run against a disposable database with the current migrations.
func TestWalletLedgerIntegration(t *testing.T) {
	url := os.Getenv("DATABASE_URL")
	if url == "" {
		t.Skip("disposable postgres required")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	s, err := Open(ctx, url)
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	check := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	exec := func(sql string, args ...any) { t.Helper(); _, err := s.pool.Exec(ctx, sql, args...); check(err) }
	owner, member, id, op, mp := uuid.NewString(), uuid.NewString(), uuid.NewString(), uuid.NewString(), uuid.NewString()
	exec(`INSERT INTO users(id,display_name) VALUES($1,'A'),($2,'B')`, owner, member)
	defer exec(`DELETE FROM users WHERE id IN ($1,$2)`, owner, member)
	exec(`INSERT INTO trips(id,name,start_date,end_date,default_currency,created_by) VALUES($1,'wallet','2026-06-12','2026-06-12','JPY',$2)`, id, owner)
	defer exec(`DELETE FROM trips WHERE id=$1`, id)
	exec(`INSERT INTO trip_participants(id,trip_id,user_id,role,display_name) VALUES($1,$2,$3,'owner','A'),($4,$2,$5,'member','B')`, op, id, owner, mp, member)
	api := trip.NewService(s)
	transfer := trip.WalletTransaction{RequestID: "transfer", Kind: "transfer", Currency: "JPY", WalletSource: "personal", AmountMinor: 20}
	done := make(chan error, 2)
	for i := 0; i < 2; i++ {
		go func() { done <- api.ApplyWalletTransaction(ctx, member, id, transfer) }()
	}
	check(<-done)
	check(<-done)
	balances := func(user string, personal, fund int64) {
		t.Helper()
		rows, err := api.WalletBalances(ctx, user, id)
		check(err)
		if len(rows) != 1 || rows[0].Currency != "JPY" || rows[0].PersonalMinor != personal || rows[0].FundMinor != fund || rows[0].FundTransferMinor != 20 {
			t.Fatalf("balances %+v", rows)
		}
	}
	balances(owner, 0, 20)
	balances(member, -20, 20)
	transfer.AmountMinor++
	if err := api.ApplyWalletTransaction(ctx, member, id, transfer); !errors.Is(err, trip.ErrConflict) {
		t.Fatalf("changed retry %v", err)
	}
	transfer.Kind = "adjust"
	transfer.WalletSource = "fund"
	if err := api.ApplyWalletTransaction(ctx, member, id, transfer); !errors.Is(err, trip.ErrForbidden) {
		t.Fatalf("member adjustment %v", err)
	}
	key, title, source := "offline-1", "lunch", "personal"
	in := trip.CreateTripExpenseInput{RequestID: &key, Title: &title, ExpenseDate: "2026-06-12", AmountMinor: 15, PayerParticipantID: mp, SplitPolicy: "equal", ParticipantIDs: []string{mp}}
	private := "calculation-private-input"
	in.Calculation = &private
	normal, err := api.CreateTripExpense(ctx, member, id, in)
	check(err)
	retry, err := api.CreateTripExpense(ctx, member, id, in)
	check(err)
	if retry.Expense.Calculation == nil || *retry.Expense.Calculation != private {
		t.Fatal("missing calculation on replay")
	}
	var cached bool
	check(s.pool.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM wallet_expense_requests WHERE trip_id=$1 AND (payload::text LIKE '%calculation-private-input%' OR response::text LIKE '%calculation-private-input%'))`, id).Scan(&cached))
	if cached {
		t.Fatal("private calculation leaked into replay cache")
	}
	in.Calculation = nil
	if retry.Expense.ID != normal.Expense.ID || normal.Expense.PaymentMethod != nil {
		t.Fatal("ordinary expense replay or method")
	}
	balances(member, -20, 20)
	key = "wallet-spend"
	in.WalletSource = &source
	otherPayer := in
	otherPayer.PayerParticipantID = op
	if _, err = api.CreateTripExpense(ctx, member, id, otherPayer); !errors.Is(err, trip.ErrValidation) {
		t.Fatalf("personal expense with other payer: %v", err)
	}
	ids := make(chan string, 2)
	for i := 0; i < 2; i++ {
		go func() { v, err := api.CreateTripExpense(ctx, member, id, in); ids <- v.Expense.ID; done <- err }()
	}
	check(<-done)
	check(<-done)
	x := <-ids
	if x != <-ids {
		t.Fatal("duplicate expense")
	}
	balances(member, -35, 20)
	otherView, err := api.GetTripExpense(ctx, owner, id, x)
	check(err)
	if otherView.Expense.WalletSource != nil {
		t.Fatal("private source disclosed")
	}
	selfView, err := api.GetTripExpense(ctx, member, id, x)
	check(err)
	if selfView.Expense.WalletSource == nil || *selfView.Expense.WalletSource != "personal" {
		t.Fatal("owner source missing")
	}
	if err := api.DeleteTripExpense(ctx, owner, id, x); !errors.Is(err, trip.ErrForbidden) {
		t.Fatalf("other user delete %v", err)
	}
	if _, err = api.UpdateTripExpense(ctx, member, id, x, trip.UpdateExpenseInput{Title: &title, AmountMinor: 15, PayerParticipantID: op, SplitPolicy: "equal", ParticipantIDs: []string{op}}); !errors.Is(err, trip.ErrValidation) {
		t.Fatalf("changed personal payer: %v", err)
	}
	excluded := false
	usd := "USD"
	_, err = api.UpdateTripExpense(ctx, member, id, x, trip.UpdateExpenseInput{Title: &title, AmountMinor: 9, Currency: &usd, PayerParticipantID: mp, SplitPolicy: "equal", ParticipantIDs: []string{mp}, IncludeInSettlement: &excluded})
	check(err)
	rows, err := api.WalletBalances(ctx, member, id)
	check(err)
	if len(rows) != 2 || rows[0].PersonalMinor != -20 || rows[1].Currency != "USD" || rows[1].PersonalMinor != -9 {
		t.Fatalf("edited balances %+v", rows)
	}
	check(api.DeleteTripExpense(ctx, member, id, x))
	balances(member, -20, 20)
	retry, err = api.CreateTripExpense(ctx, member, id, in)
	check(err)
	if retry.Expense.ID != x {
		t.Fatal("recreated deleted expense")
	}
	balances(member, -20, 20)
	// A non-creator can deposit and spend fund cash. Cash-only legacy records stay unlinked.
	fund := "fund"
	check(api.ApplyWalletTransaction(ctx, member, id, trip.WalletTransaction{RequestID: "deposit", Kind: "deposit", WalletSource: fund, Currency: "JPY", AmountMinor: 5}))
	key = "fund-spend"
	in.WalletSource = &fund
	in.AmountMinor = 30
	spent, err := api.CreateTripExpense(ctx, member, id, in)
	check(err)
	if spent.Expense.PaymentMethod == nil || *spent.Expense.PaymentMethod != "cash" {
		t.Fatal("linked expense must be cash")
	}
	balances(owner, 0, -5)
	// Changing the settlement flag must not make the cash expense count twice.
	include := true
	_, err = api.UpdateTripExpense(ctx, member, id, spent.Expense.ID, trip.UpdateExpenseInput{Title: &title, AmountMinor: 30, PayerParticipantID: mp, SplitPolicy: "equal", ParticipantIDs: []string{mp, op}, IncludeInSettlement: &include})
	check(err)
	balances(owner, 0, -5)
	balances(member, -20, -5)
	in.AmountMinor++
	if _, err := api.CreateTripExpense(ctx, member, id, in); !errors.Is(err, trip.ErrConflict) {
		t.Fatalf("different expense payload: %v", err)
	}
	check(api.ApplyWalletTransaction(ctx, owner, id, trip.WalletTransaction{RequestID: "adjust", Kind: "adjust", WalletSource: fund, Currency: "JPY", AmountMinor: -2}))
	balances(member, -20, -7)

	for _, requestID := range []string{"fund-a", "fund-b"} {
		request := in
		request.RequestID = &requestID
		request.AmountMinor = 8
		go func(r trip.CreateTripExpenseInput) { _, err := api.CreateTripExpense(ctx, member, id, r); done <- err }(request)
	}
	check(<-done)
	check(<-done)
	balances(owner, 0, -23)
	breakdown, err := api.WalletBalances(ctx, owner, id)
	check(err)
	if breakdown[0].FundDepositMinor != 5 || breakdown[0].FundAdjustmentMinor != -2 {
		t.Fatal("incorrect fund breakdown")
	}
	// A legacy deposit has no recording time, and another member's personal deposit
	// must never appear in the shared transaction list.
	exec(`INSERT INTO wallet_transactions(trip_id, actor, request_id, kind, wallet_source, currency, amount_minor, recorded_at)
	      VALUES ($1,$2,'legacy','deposit','fund','JPY',11,NULL), ($1,$2,'private','deposit','personal','JPY',12345,now())`, id, member)
	rows, err = api.WalletBalances(ctx, owner, id)
	check(err)
	entries := rows[0].FundEntries
	if len(entries) != 4 || rows[0].PersonalMinor != 0 {
		t.Fatalf("unexpected shared wallet %+v", rows)
	}
	for _, entry := range entries {
		if entry.AmountMinor == 12345 || (entry.AmountMinor == 11) != (entry.RecordedAt == nil) {
			t.Fatalf("unexpected fund entry %+v", entry)
		}
	}
	exec(`DELETE FROM trip_participants WHERE trip_id=$1 AND user_id=$2`, id, member)
	if _, err := api.WalletBalances(ctx, member, id); !errors.Is(err, trip.ErrForbidden) {
		t.Fatalf("former member balance access %v", err)
	}

}
