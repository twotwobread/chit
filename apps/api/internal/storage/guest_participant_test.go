package storage

import (
	"context"
	"errors"
	"github.com/google/uuid"
	"github.com/twotwobread/i-um/apps/api/internal/trip"
	"os"
	"testing"
	"time"
)

func TestGuestPaysWithoutAnAccount(t *testing.T) {
	url := os.Getenv("DATABASE_URL")
	if url == "" {
		t.Skip("disposable postgres required")
	}
	ctx := context.Background()
	s, err := Open(ctx, url)
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	owner := uuid.NewString()
	if _, err = s.pool.Exec(ctx, "INSERT INTO users(id,display_name) VALUES($1,'A')", owner); err != nil {
		t.Fatal(err)
	}
	day := time.Now().UTC()
	created, err := s.CreateTripWithOwner(ctx, trip.CreateRecord{Name: "Guest", StartDate: day, EndDate: day, DefaultCurrency: "KRW", DefaultTravelMode: "transit", CreatedBy: owner, OwnerDisplayName: "A", GuestNames: []string{"B"}})
	if err != nil {
		t.Fatal(err)
	}
	tid := created.Trip.ID
	svc := trip.NewService(s)
	if _, err := svc.Update(ctx, uuid.NewString(), tid, trip.UpdateInput{AddGuestNames: []string{"C"}}); !errors.Is(err, trip.ErrForbidden) {
		t.Fatalf("outsider added guest: %v", err)
	}
	if _, err := svc.Update(ctx, owner, tid, trip.UpdateInput{AddGuestNames: []string{"B"}}); err != nil {
		t.Fatalf("repeat guest: %v", err)
	}
	people, err := s.queries.ListTripParticipantsByTripID(ctx, mustUUID(tid))
	if err != nil || len(people) != 2 || people[1].UserID != "" || people[1].DisplayName != "B" {
		t.Fatalf("participants %v err %v", people, err)
	}
	guest := people[1].ID
	_, err = s.CreateTripExpense(ctx, trip.CreateTripExpenseRecord{TripID: tid, ExpenseDate: day, Title: stringPtr("food"), AmountMinor: 12000, ExpenseKind: trip.ExpenseKindRegular, PayerParticipantID: guest, SplitPolicy: trip.ExpenseSplitPolicyEqual, ParticipantIDs: []string{created.OwnerParticipant.ID, guest}, IncludeInSettlement: true, CreatedBy: owner})
	if err != nil {
		t.Fatal(err)
	}
	mixed, err := s.CreateTripExpense(ctx, trip.CreateTripExpenseRecord{
		TripID: tid, ExpenseDate: day, Title: stringPtr("mixed"), AmountMinor: 2000,
		ExpenseKind: trip.ExpenseKindRegular, PayerParticipantID: guest, SplitPolicy: trip.ExpenseSplitPolicyEqual,
		ParticipantIDs: []string{created.OwnerParticipant.ID, guest}, IncludeInSettlement: true, CreatedBy: owner,
		Payments: []trip.ExpensePaymentPart{{ParticipantID: guest, PaymentMethod: "card", AmountMinor: 1000}, {ParticipantID: created.OwnerParticipant.ID, PaymentMethod: "cash", AmountMinor: 1000}},
	})
	if err != nil || len(mixed.Expense.Payments) != 2 {
		t.Fatalf("mixed guest payment: %v %v", mixed, err)
	}
	eid := created.Trip.EventContext.EventID
	preview, err := s.EventClosure(ctx, owner, eid, nil)
	if err != nil || len(preview.Transfers) != 1 || preview.Transfers[0].AmountMinor != 6000 || preview.Transfers[0].Sender != "A" || preview.Transfers[0].Receiver != "B" {
		t.Fatalf("preview %v err %v", preview, err)
	}
	if _, err = s.EventClosure(ctx, owner, eid, &preview.Revision); err != nil {
		t.Fatal(err)
	}
	requests, err := s.PersonalRequests(ctx, owner)
	if err != nil || len(requests) != 1 || !requests[0].Sending {
		t.Fatalf("requests %v err %v", requests, err)
	}
	if err = s.UpdateTransfer(ctx, owner, requests[0].ID, "confirmed"); !errors.Is(err, trip.ErrForbidden) {
		t.Fatalf("owner confirmed: %v", err)
	}
	if err = s.UpdateTransfer(ctx, guest, requests[0].ID, "confirmed"); !errors.Is(err, trip.ErrNotFound) {
		t.Fatalf("guest confirmed: %v", err)
	}
}
