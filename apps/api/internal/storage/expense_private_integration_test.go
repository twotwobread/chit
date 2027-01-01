package storage

import (
	"context"
	"errors"
	"os"
	"testing"
	"time"

	"github.com/twotwobread/i-um/apps/api/internal/trip"
)

func TestPrivateCalculationRoundTrip(t *testing.T) {
	databaseURL := os.Getenv("DATABASE_URL")
	if databaseURL == "" {
		t.Skip("DATABASE_URL is required for storage integration test")
	}

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	store, err := Open(ctx, databaseURL)
	if err != nil {
		t.Fatalf("open store: %v", err)
	}
	defer store.Close()

	ownerUserID := insertTripRepositoryTestUser(t, ctx, store, "idempotent owner")
	memberUserID := insertTripRepositoryTestUser(t, ctx, store, "idempotent member")
	tripID := insertTripRepositoryTestTrip(t, ctx, store, "idempotent quick expense trip", ownerUserID)
	ownerParticipantID := insertTripRepositoryTestParticipant(t, ctx, store, tripID, ownerUserID, trip.RoleOwner, "민수")
	memberParticipantID := insertTripRepositoryTestParticipant(t, ctx, store, tripID, memberUserID, trip.RoleMember, "지영")
	tripDayID := tripRepositoryTestDayID(t, ctx, store, tripID, "2026-07-11")
	placeID := insertTripRepositoryTestPlace(t, ctx, store, tripID, "도톤보리", "food")
	scheduleItemID := insertTripRepositoryTestScheduleItem(t, ctx, store, tripID, tripDayID, placeID, "도톤보리", "", "", "", 1, "0000000000000001024", 1, false)
	service := trip.NewService(store)
	raw := `{"version":1,"fx":{"basis":"charge","currency":"TWD","amount":"3419","won":"165583"}}`
	ids := []string{ownerParticipantID, memberParticipantID}
	input := trip.CreateQuickExpenseInput{ScheduleItemID: &scheduleItemID, AmountMinor: 165583, Currency: stringPtr("KRW"), PayerParticipantID: memberParticipantID, SplitPolicy: trip.ExpenseSplitPolicyEqual, ParticipantIDs: ids, Calculation: &raw, ClientMutationID: stringPtr("calculation-retry")}
	first, err := service.CreateQuickExpense(ctx, ownerUserID, tripID, tripDayID, input)
	if err != nil {
		t.Fatal(err)
	}
	again, err := service.CreateQuickExpense(ctx, ownerUserID, tripID, tripDayID, input)
	if err != nil || first.Expense.ID != again.Expense.ID {
		t.Fatalf("retry: %v", err)
	}
	check := func(user string, visible bool) {
		t.Helper()
		assert := func(p *string) {
			t.Helper()
			if visible && (p == nil || *p != raw) || !visible && p != nil {
				t.Fatalf("unexpected visibility, expected %t", visible)
			}
		}
		got, err := service.GetDayExpense(ctx, user, tripID, tripDayID, first.Expense.ID)
		if err != nil {
			t.Fatal(err)
		}
		if got.Expense.CanEditCalculation == nil || *got.Expense.CanEditCalculation != (user == ownerUserID) {
			t.Fatal("wrong edit permission")
		}
		assert(got.Expense.Calculation)
		list, err := service.ListDayExpenses(ctx, user, tripID, tripDayID)
		if err != nil || len(list.Expenses) != 1 {
			t.Fatalf("day list: %v", err)
		}
		assert(list.Expenses[0].Calculation)
		all, err := service.ListTripExpenses(ctx, user, tripID, "")
		if err != nil {
			t.Fatal(err)
		}
		for _, day := range all.Days {
			for _, e := range day.Expenses {
				if e.ID == first.Expense.ID {
					assert(e.Calculation)
					return
				}
			}
		}
		t.Fatal("missing from trip list")
	}
	check(ownerUserID, true)
	check(memberUserID, false)
	update := trip.UpdateExpenseInput{ScheduleItemID: &scheduleItemID, AmountMinor: input.AmountMinor, Currency: input.Currency, PayerParticipantID: memberParticipantID, SplitPolicy: input.SplitPolicy, ParticipantIDs: ids, Memo: stringPtr("changed")}
	forged := update
	forged.Calculation = &raw
	if _, err := service.UpdateExpense(ctx, memberUserID, tripID, tripDayID, first.Expense.ID, forged); !errors.Is(err, trip.ErrForbidden) {
		t.Fatalf("unexpected replacement result: %v", err)
	}
	apply := func() {
		t.Helper()
		if _, err := service.UpdateExpense(ctx, ownerUserID, tripID, tripDayID, first.Expense.ID, update); err != nil {
			t.Fatal(err)
		}
	}
	apply()
	check(ownerUserID, true)
	update.AmountMinor++
	apply()
	check(ownerUserID, false)
}
