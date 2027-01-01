package trip

import (
	"context"
	"errors"
	"strings"
	"testing"
)

func calculationTestRepo() *fakeRepository {
	return &fakeRepository{
		trip:          Trip{ID: testTripID, StartDate: "2026-07-10", EndDate: "2026-07-13", DefaultCurrency: "JPY"},
		tripFound:     true,
		isParticipant: true,
	}
}

func TestNormalizeExpenseCalculation(t *testing.T) {
	maxValue := strings.Repeat("가", MaxExpenseCalculationLength)
	tests := []struct {
		name    string
		value   *string
		want    *string
		wantErr bool
	}{
		{name: "omitted", value: nil, want: nil},
		{name: "blank is absent", value: stringPtr("  \n "), want: nil},
		{name: "opaque text is kept verbatim", value: stringPtr(` {"items":[1, 2]} `), want: stringPtr(` {"items":[1, 2]} `)},
		{name: "max length counts characters", value: &maxValue, want: &maxValue},
		{name: "too long", value: stringPtr(maxValue + "a"), wantErr: true},
		{name: "nul byte", value: stringPtr("a\x00b"), wantErr: true},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got, err := normalizeExpenseCalculation(tt.value)
			if tt.wantErr {
				if !errors.Is(err, ErrValidation) {
					t.Fatalf("expected ErrValidation, got %v", err)
				}
				return
			}
			if err != nil {
				t.Fatalf("unexpected error: %v", err)
			}
			if (got == nil) != (tt.want == nil) || (got != nil && *got != *tt.want) {
				t.Fatalf("got %#v, want %#v", got, tt.want)
			}
		})
	}
}

func TestServiceCreateQuickExpensePassesCalculation(t *testing.T) {
	repo := calculationTestRepo()
	_, err := newTestService(repo).CreateQuickExpense(context.Background(), "user-1", testTripID, "2026-07-11", CreateQuickExpenseInput{
		ScheduleItemID:     stringPtr(testUUID(7001)),
		AmountMinor:        1000,
		PayerParticipantID: testUUID(2001),
		SplitPolicy:        ExpenseSplitPolicyEqual,
		ParticipantIDs:     []string{testUUID(2002)},
		Calculation:        stringPtr(`{"v":1}`),
	})
	if err != nil {
		t.Fatalf("CreateQuickExpense returned error: %v", err)
	}
	if repo.quickExpenseRecord.Calculation == nil || *repo.quickExpenseRecord.Calculation != `{"v":1}` {
		t.Fatalf("expected calculation on record, got %#v", repo.quickExpenseRecord.Calculation)
	}
	if repo.quickExpenseRecord.AmountMinor != 1000 {
		t.Fatalf("calculation must not alter amount, got %d", repo.quickExpenseRecord.AmountMinor)
	}
}

func TestServiceCreateQuickExpenseRejectsOversizedCalculation(t *testing.T) {
	repo := calculationTestRepo()
	_, err := newTestService(repo).CreateQuickExpense(context.Background(), "user-1", testTripID, "2026-07-11", CreateQuickExpenseInput{
		ScheduleItemID:     stringPtr(testUUID(7001)),
		AmountMinor:        1000,
		PayerParticipantID: testUUID(2001),
		SplitPolicy:        ExpenseSplitPolicyEqual,
		ParticipantIDs:     []string{testUUID(2002)},
		Calculation:        stringPtr(strings.Repeat("x", MaxExpenseCalculationLength+1)),
	})
	if !errors.Is(err, ErrValidation) {
		t.Fatalf("expected ErrValidation, got %v", err)
	}
	if repo.quickExpenseCalled {
		t.Fatal("expected repository not to be called")
	}
}

func TestServiceCreateTripExpensePassesCalculation(t *testing.T) {
	repo := calculationTestRepo()
	_, err := newTestService(repo).CreateTripExpense(context.Background(), "user-1", testTripID, CreateTripExpenseInput{
		Title:              stringPtr("항공권"),
		ExpenseDate:        "2026-06-12",
		AmountMinor:        650000,
		PayerParticipantID: testUUID(2001),
		SplitPolicy:        ExpenseSplitPolicyEqual,
		ParticipantIDs:     []string{testUUID(2002)},
		Calculation:        stringPtr("private-input"),
	})
	if err != nil {
		t.Fatalf("CreateTripExpense returned error: %v", err)
	}
	if repo.tripExpenseRecord.Calculation == nil || *repo.tripExpenseRecord.Calculation != "private-input" {
		t.Fatalf("expected calculation on record, got %#v", repo.tripExpenseRecord.Calculation)
	}

	repo = calculationTestRepo()
	_, err = newTestService(repo).CreateTripExpense(context.Background(), "user-1", testTripID, CreateTripExpenseInput{
		Title:              stringPtr("항공권"),
		ExpenseDate:        "2026-06-12",
		AmountMinor:        650000,
		PayerParticipantID: testUUID(2001),
		SplitPolicy:        ExpenseSplitPolicyEqual,
		ParticipantIDs:     []string{testUUID(2002)},
		Calculation:        stringPtr(strings.Repeat("x", MaxExpenseCalculationLength+1)),
	})
	if !errors.Is(err, ErrValidation) || repo.tripExpenseCalled {
		t.Fatalf("expected ErrValidation without repository call, got err=%v called=%v", err, repo.tripExpenseCalled)
	}
}

func TestServiceUpdateExpenseCalculationIntent(t *testing.T) {
	base := func(calculation *string) UpdateExpenseInput {
		return UpdateExpenseInput{
			AmountMinor:        1000,
			PayerParticipantID: testUUID(2001),
			SplitPolicy:        ExpenseSplitPolicyEqual,
			ParticipantIDs:     []string{testUUID(2002)},
			Title:              stringPtr("저녁"),
			Calculation:        calculation,
		}
	}
	tests := []struct {
		name  string
		input *string
		want  *string
	}{
		{name: "omitted keeps server decision", input: nil, want: nil},
		{name: "blank requests clear", input: stringPtr(" "), want: stringPtr("")},
		{name: "value replaces", input: stringPtr("next"), want: stringPtr("next")},
	}
	for _, tt := range tests {
		t.Run("day "+tt.name, func(t *testing.T) {
			repo := calculationTestRepo()
			if _, err := newTestService(repo).UpdateExpense(context.Background(), "user-1", testTripID, "2026-07-11", testUUID(9001), base(tt.input)); err != nil {
				t.Fatalf("UpdateExpense returned error: %v", err)
			}
			got := repo.updatedExpenseRecord.Calculation
			if (got == nil) != (tt.want == nil) || (got != nil && *got != *tt.want) {
				t.Fatalf("got %#v, want %#v", got, tt.want)
			}
		})
		t.Run("trip "+tt.name, func(t *testing.T) {
			repo := calculationTestRepo()
			if _, err := newTestService(repo).UpdateTripExpense(context.Background(), "user-1", testTripID, testUUID(9001), base(tt.input)); err != nil {
				t.Fatalf("UpdateTripExpense returned error: %v", err)
			}
			got := repo.updatedExpenseRecord.Calculation
			if (got == nil) != (tt.want == nil) || (got != nil && *got != *tt.want) {
				t.Fatalf("got %#v, want %#v", got, tt.want)
			}
		})
	}

	repo := calculationTestRepo()
	_, err := newTestService(repo).UpdateExpense(context.Background(), "user-1", testTripID, "2026-07-11", testUUID(9001), base(stringPtr(strings.Repeat("x", MaxExpenseCalculationLength+1))))
	if !errors.Is(err, ErrValidation) || repo.updatedExpenseCalled {
		t.Fatalf("expected ErrValidation without repository call, got err=%v called=%v", err, repo.updatedExpenseCalled)
	}
}

func TestExpenseCalculationArithmeticChanged(t *testing.T) {
	before := ExpenseArithmetic{AmountMinor: 1000, Currency: "KRW", Splits: []ExpenseArithmeticSplit{{ParticipantID: "a", AmountMinor: 500}, {ParticipantID: "b", AmountMinor: 500}}}
	same := before
	same.Splits = append([]ExpenseArithmeticSplit(nil), before.Splits...)
	if before.Changed(same) {
		t.Fatal("identical arithmetic must not count as changed")
	}
	same.Splits[0], same.Splits[1] = same.Splits[1], same.Splits[0]
	if before.Changed(same) {
		t.Fatal("display order must not invalidate a calculation")
	}
	amount := same
	amount.AmountMinor = 1001
	currency := same
	currency.Currency = "JPY"
	splitAmount := ExpenseArithmetic{AmountMinor: 1000, Currency: "KRW", Splits: []ExpenseArithmeticSplit{{ParticipantID: "a", AmountMinor: 400}, {ParticipantID: "b", AmountMinor: 600}}}
	splitPeople := ExpenseArithmetic{AmountMinor: 1000, Currency: "KRW", Splits: []ExpenseArithmeticSplit{{ParticipantID: "a", AmountMinor: 500}, {ParticipantID: "c", AmountMinor: 500}}}
	splitCount := ExpenseArithmetic{AmountMinor: 1000, Currency: "KRW", Splits: []ExpenseArithmeticSplit{{ParticipantID: "a", AmountMinor: 1000}}}
	for name, next := range map[string]ExpenseArithmetic{"amount": amount, "currency": currency, "split amount": splitAmount, "split people": splitPeople, "split count": splitCount} {
		if !before.Changed(next) {
			t.Fatalf("expected %s change to count as changed", name)
		}
	}
}
