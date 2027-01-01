package trip

import (
	"errors"
	"testing"
)

func TestMixedPaymentsSettleEachPayersContribution(t *testing.T) {
	a, b := "a", "b"
	expense := SettlementExpenseInput{AmountMinor: 10000, Currency: "KRW", Payments: []SettlementPaymentInput{
		{ParticipantID: &a, DisplayName: "A", ParticipantLive: true, AmountMinor: 2000},
		{ParticipantID: &b, DisplayName: "B", ParticipantLive: true, AmountMinor: 4000},
		{ParticipantID: &a, DisplayName: "A", ParticipantLive: true, AmountMinor: 4000},
	}, Splits: []SettlementSplitInput{{ParticipantID: &a, ParticipantLive: true, AmountMinor: 5000}, {ParticipantID: &b, ParticipantLive: true, AmountMinor: 5000}}}
	input := SettlementInput{Participants: []SettlementParticipantInput{{ParticipantID: a, DisplayName: "A"}, {ParticipantID: b, DisplayName: "B"}}, Expenses: []SettlementExpenseInput{expense}}
	result, err := BuildTripSettlement("trip", "KRW", input)
	if err != nil {
		t.Fatal(err)
	}
	transfers := result.CurrencySummaries[0].SuggestedTransfers
	if len(transfers) != 1 || transfers[0].AmountMinor != 1000 || *transfers[0].FromParticipant.ParticipantID != b || *transfers[0].ToParticipant.ParticipantID != a {
		t.Fatalf("unexpected transfers: %+v", transfers)
	}
	input.Expenses[0].Payments[0].AmountMinor--
	if _, err = BuildTripSettlement("trip", "KRW", input); !errors.Is(err, ErrSettlementDataInconsistent) {
		t.Fatalf("expected unbalanced payments to fail, got %v", err)
	}
}
