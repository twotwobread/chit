package storage

import (
	"context"
	"errors"
	"os"
	"reflect"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/twotwobread/i-um/apps/api/internal/trip"
)

func TestPartialRefundBeforeClosure(t *testing.T) {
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
	owner, author, member := uuid.NewString(), uuid.NewString(), uuid.NewString()
	if _, err = s.pool.Exec(ctx, "insert into users(id,display_name) values($1,'A'),($2,'B'),($3,'C')", owner, author, member); err != nil {
		t.Fatal(err)
	}
	day := time.Now().UTC()
	created, err := s.CreateTripWithOwner(ctx, trip.CreateRecord{Name: "refund", StartDate: day, EndDate: day, DefaultCurrency: "KRW", DefaultTravelMode: "transit", CreatedBy: owner, OwnerDisplayName: "A"})
	if err != nil {
		t.Fatal(err)
	}
	tid := created.Trip.ID
	event := created.Trip.EventContext.EventID
	var b string
	if err = s.pool.QueryRow(ctx, "insert into trip_participants(trip_id,user_id,role,display_name) values($1,$2,'member','B') returning id::text", tid, author).Scan(&b); err != nil {
		t.Fatal(err)
	}
	if _, err = s.pool.Exec(ctx, "insert into trip_participants(trip_id,user_id,role,display_name) values($1,$2,'member','C')", tid, member); err != nil {
		t.Fatal(err)
	}
	a := created.OwnerParticipant.ID
	expense, err := s.CreateTripExpense(ctx, trip.CreateTripExpenseRecord{TripID: tid, ExpenseDate: day, Title: stringPtr("가상 구매"), AmountMinor: 100000, ExpenseKind: trip.ExpenseKindRegular, PayerParticipantID: a, SplitPolicy: trip.ExpenseSplitPolicyEqual, ParticipantIDs: []string{a, b}, IncludeInSettlement: true, CreatedBy: author, Calculation: stringPtr(`{"version":1,"mixed":{"items":[{"name":"가방"}]},"private":"author-only"}`)})
	if err != nil {
		t.Fatal(err)
	}
	svc := trip.NewService(s)
	record := func(user string, r trip.ExpenseRefund) error {
		_, err := svc.ExpenseRefunds(ctx, user, tid, expense.Expense.ID, &r)
		return err
	}
	preview := func(amount int64) trip.LedgerPreview {
		t.Helper()
		p, err := s.EventClosure(ctx, owner, event, nil)
		if err != nil || len(p.Transfers) != 1 || p.Transfers[0].Sender != "B" || p.Transfers[0].Receiver != "A" || p.Transfers[0].AmountMinor != amount {
			t.Fatalf("preview %v %v", p, err)
		}
		return p
	}
	before := preview(50000)
	r := trip.ExpenseRefund{OperationID: uuid.NewString(), RefundDate: "2026-08-30", Receiver: a, Conversion: &trip.RefundConversion{Currency: "JPY", AmountMinor: 2000, Basis: "가상 명세 1엔당 10원"}, Allocations: []trip.RefundAllocation{{Item: "가방", ParticipantID: b, AmountMinor: 20000}}}
	if err = record(member, r); !errors.Is(err, trip.ErrForbidden) {
		t.Fatalf("member: %v", err)
	}
	if err = record(uuid.NewString(), r); !errors.Is(err, trip.ErrNotFound) {
		t.Fatalf("outsider: %v", err)
	}
	done := make(chan error, 2)
	for _, u := range []string{owner, author} {
		go func(user string) { done <- record(user, r) }(u)
	}
	for range 2 {
		if err := <-done; err != nil {
			t.Fatal(err)
		}
	}
	preview(30000)
	history, err := svc.ExpenseRefunds(ctx, member, tid, expense.Expense.ID, nil)
	if err != nil || len(history) != 1 || !reflect.DeepEqual(history[0], r) {
		t.Fatalf("history %v %v", history, err)
	}
	changed := r
	changed.Receiver = b
	if err := record(owner, changed); !errors.Is(err, trip.ErrConflict) {
		t.Fatalf("changed replay: %v", err)
	}
	if _, err := s.EventClosure(ctx, owner, event, &before.Revision); !errors.Is(err, trip.ErrLedgerConflict) {
		t.Fatalf("stale preview: %v", err)
	}
	// Both requests fit alone, but only one can consume the remaining B burden.
	for range 2 {
		next := trip.ExpenseRefund{OperationID: uuid.NewString(), RefundDate: r.RefundDate, Receiver: b, Allocations: []trip.RefundAllocation{{Item: "가방", ParticipantID: b, AmountMinor: 25000}}}
		go func() { done <- record(author, next) }()
	}
	wins := 0
	for range 2 {
		err := <-done
		if err == nil {
			wins++
		} else if !errors.Is(err, trip.ErrValidation) {
			t.Fatal(err)
		}
	}
	if wins != 1 {
		t.Fatalf("concurrent refunds accepted: %d", wins)
	}
	// The author can select the original item by position. Labels from a
	// different private item cannot be attached using the same position.
	index := 0
	linked := trip.ExpenseRefund{OperationID: uuid.NewString(), RefundDate: r.RefundDate, Receiver: b, Allocations: []trip.RefundAllocation{{Item: "다른 품목", ItemIndex: &index, ParticipantID: b, AmountMinor: 1}}}
	if err := record(author, linked); !errors.Is(err, trip.ErrValidation) {
		t.Fatalf("mismatched item: %v", err)
	}
	linked.Allocations[0].Item = "가방"
	if err := record(author, linked); err != nil {
		t.Fatal(err)
	}
	listed, err := s.ListTripExpenses(ctx, tid, "")
	if err != nil || len(listed.TripExpenses) != 1 || len(listed.TripExpenses[0].Refunds) != 3 || listed.TripExpenses[0].AmountMinor != 100000 || listed.TripExpenses[0].Calculation != nil {
		t.Fatalf("list view %v %v", listed, err)
	}
	p := preview(30000)
	// Closing with a stale revision must lose if the new refund commits first.
	// If closing wins, even a net-neutral refund must be rejected.
	linked.OperationID = uuid.NewString()
	applied, closed := make(chan error, 1), make(chan error, 1)
	go func() { applied <- record(author, linked) }()
	go func() { _, err := s.EventClosure(ctx, owner, event, &p.Revision); closed <- err }()
	writeErr, closeErr := <-applied, <-closed
	if writeErr == nil {
		if !errors.Is(closeErr, trip.ErrLedgerConflict) {
			t.Fatalf("stale close after refund: %v", closeErr)
		}
		p = preview(30000)
		if _, err = s.EventClosure(ctx, owner, event, &p.Revision); err != nil {
			t.Fatal(err)
		}
	} else if !lockedError(writeErr) || closeErr != nil {
		t.Fatalf("refund/close race: %v %v", writeErr, closeErr)
	}
	requests, err := s.PersonalRequests(ctx, owner)
	if err != nil || len(requests) != 1 {
		t.Fatalf("requests %v %v", requests, err)
	}
	if err = s.UpdateTransfer(ctx, author, requests[0].ID, "sent"); err != nil {
		t.Fatal(err)
	}
	if err = s.UpdateTransfer(ctx, owner, requests[0].ID, "confirmed"); err != nil {
		t.Fatal(err)
	}
	if err = record(owner, r); !lockedError(err) {
		t.Fatalf("closed replay: %v", err)
	}
	if _, err = s.pool.Exec(ctx, "DELETE FROM expense_refunds WHERE expense_id=$1", expense.Expense.ID); !lockedError(err) {
		t.Fatalf("closed refund deletion: %v", err)
	}
	if _, err = s.pool.Exec(ctx, "UPDATE expense_refunds SET payload=payload WHERE expense_id=$1", expense.Expense.ID); !lockedError(err) {
		t.Fatalf("closed refund update: %v", err)
	}
	after, err := s.PersonalRequests(ctx, owner)
	if err != nil || len(after) != 1 || after[0].ID != requests[0].ID || after[0].Status != "confirmed" || after[0].AmountMinor != 30000 {
		t.Fatalf("after close %v %v", after, err)
	}
}
