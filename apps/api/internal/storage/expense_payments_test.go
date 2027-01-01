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

func TestMixedExpensePaymentsRoundTrip(t *testing.T) {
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
	exec := func(query string, args ...any) { t.Helper(); _, err := s.pool.Exec(ctx, query, args...); check(err) }
	owner, other, tid, a, b := uuid.NewString(), uuid.NewString(), uuid.NewString(), uuid.NewString(), uuid.NewString()
	exec(`INSERT INTO users(id,display_name) VALUES($1,'A'),($2,'B')`, owner, other)
	defer exec(`DELETE FROM users WHERE id IN ($1,$2)`, owner, other)
	exec(`INSERT INTO trips(id,name,start_date,end_date,default_currency,created_by) VALUES($1,'T','2026-06-12','2026-06-12','KRW',$2)`, tid, owner)
	defer exec(`DELETE FROM trips WHERE id=$1`, tid)
	exec(`INSERT INTO trip_participants(id,trip_id,user_id,role,display_name) VALUES($1,$2,$3,'owner','A'),($4,$2,$5,'member','B')`, a, tid, owner, b, other)
	api := trip.NewService(s)
	key, title, personal, fund := "mixed-receipt", "receipt", "personal", "fund"
	in := trip.CreateTripExpenseInput{RequestID: &key, Title: &title, ExpenseDate: "2026-06-12", AmountMinor: 10000, PayerParticipantID: a, SplitPolicy: "manual", ManualSplits: []trip.ManualExpenseSplitInput{{ParticipantID: a, AmountMinor: 5000}, {ParticipantID: b, AmountMinor: 5000}}, Payments: []trip.ExpensePaymentPart{{ParticipantID: a, PaymentMethod: "cash", AmountMinor: 6000, WalletSource: &personal}, {ParticipantID: b, PaymentMethod: "card", AmountMinor: 4000}}}
	for _, invalid := range []func(*trip.CreateTripExpenseInput){
		func(i *trip.CreateTripExpenseInput) { i.Payments[0].AmountMinor-- },
		func(i *trip.CreateTripExpenseInput) { i.ManualSplits[1].AmountMinor-- },
		func(i *trip.CreateTripExpenseInput) { i.Payments[0].WalletSource = &fund },
		func(i *trip.CreateTripExpenseInput) {
			i.Payments[1].PaymentMethod = "cash"
			i.Payments[1].WalletSource = &personal
		},
	} {
		bad := in
		bad.Payments = append([]trip.ExpensePaymentPart{}, in.Payments...)
		bad.ManualSplits = append([]trip.ManualExpenseSplitInput{}, in.ManualSplits...)
		invalid(&bad)
		if _, err := api.CreateTripExpense(ctx, owner, tid, bad); !errors.Is(err, trip.ErrValidation) {
			t.Fatalf("invalid request: %v", err)
		}
	}
	type creation struct {
		id  string
		err error
	}
	replies := make(chan creation, 2)
	for n := 0; n < 2; n++ {
		go func() { r, err := api.CreateTripExpense(ctx, owner, tid, in); replies <- creation{r.Expense.ID, err} }()
	}
	first, second := <-replies, <-replies
	check(first.err)
	check(second.err)
	if first.id != second.id {
		t.Fatal("different expenses")
	}
	id := first.id
	wantBalance := func(want int64) {
		t.Helper()
		rows, err := api.WalletBalances(ctx, owner, tid)
		check(err)
		if len(rows) != 1 || rows[0].PersonalMinor != want || rows[0].FundMinor != 0 {
			t.Fatalf("balances %+v", rows)
		}
	}
	wantBalance(-6000)
	for _, user := range []string{owner, other} {
		view, err := api.GetTripExpense(ctx, user, tid, id)
		check(err)
		ps := view.Expense.Payments
		if len(ps) != 2 || ps[0].DisplayName == nil || *ps[0].DisplayName != "A" || (ps[0].WalletSource != nil) != (user == owner) {
			t.Fatalf("read payments %+v", ps)
		}
	}
	result, err := api.GetTripSettlement(ctx, owner, tid)
	check(err)
	transfers := result.CurrencySummaries[0].SuggestedTransfers
	if len(transfers) != 1 || *transfers[0].FromParticipant.ParticipantID != b || *transfers[0].ToParticipant.ParticipantID != a || transfers[0].AmountMinor != 1000 {
		t.Fatalf("transfers %+v", transfers)
	}
	if err := api.DeleteTripExpense(ctx, other, tid, id); !errors.Is(err, trip.ErrForbidden) {
		t.Fatalf("other user delete: %v", err)
	}
	edit := trip.UpdateExpenseInput{Title: &title, AmountMinor: 10000, PayerParticipantID: a, SplitPolicy: "manual", ManualSplits: in.ManualSplits, Payments: in.Payments}
	edit.Payments[0].AmountMinor = 7000
	edit.Payments[1].AmountMinor = 3000
	for n := 0; n < 2; n++ {
		_, err := api.UpdateTripExpense(ctx, owner, tid, id, edit)
		check(err)
		wantBalance(-7000)
	}
	edit.Payments = nil
	saved, err := api.UpdateTripExpense(ctx, owner, tid, id, edit)
	check(err)
	if len(saved.Expense.Payments) != 2 {
		t.Fatal("omitting payments erased contributions")
	}
	edit.Payments = []trip.ExpensePaymentPart{}
	method := "card"
	edit.PaymentMethod = &method
	converted, err := api.UpdateTripExpense(ctx, owner, tid, id, edit)
	check(err)
	if len(converted.Expense.Payments) != 0 || converted.Expense.PaymentMethod == nil || *converted.Expense.PaymentMethod != method {
		t.Fatalf("single conversion %+v", converted.Expense)
	}
	check(api.DeleteTripExpense(ctx, owner, tid, id))
	balances, err := api.WalletBalances(ctx, owner, tid)
	check(err)
	if len(balances) != 0 {
		t.Fatalf("deletion left debit %+v", balances)
	}
}
