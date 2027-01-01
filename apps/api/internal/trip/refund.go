package trip

import (
	"context"
	"strings"
	"time"
	"unicode/utf8"
)

type ExpenseRefund struct {
	OperationID string             `json:"operationId"`
	RefundDate  string             `json:"refundDate"`
	Receiver    string             `json:"receiverParticipantId"`
	Allocations []RefundAllocation `json:"allocations"`
	Conversion  *RefundConversion  `json:"conversion,omitempty"`
}
type RefundAllocation struct {
	ItemIndex     *int   `json:"itemIndex,omitempty"`
	Item          string `json:"item"`
	ParticipantID string `json:"participantId"`
	AmountMinor   int64  `json:"amountMinor"`
}
type RefundConversion struct {
	Currency    string `json:"currency"`
	AmountMinor int64  `json:"amountMinor"`
	Basis       string `json:"basis"`
}
type refundRepository interface {
	ExpenseRefunds(context.Context, string, string, string, *ExpenseRefund) ([]ExpenseRefund, error)
}

func (s *Service) ExpenseRefunds(ctx context.Context, user, tripID, expenseID string, refund *ExpenseRefund) ([]ExpenseRefund, error) {
	if user == "" {
		return nil, ErrUnauthorized
	}
	if !isUUID(tripID) || !isUUID(expenseID) {
		return nil, ErrValidation
	}
	if refund != nil {
		if _, err := time.Parse(dateLayout, refund.RefundDate); err != nil || !isUUID(refund.OperationID) || !isUUID(refund.Receiver) || len(refund.Allocations) == 0 || len(refund.Allocations) > 256 {
			return nil, ErrValidation
		}
		normalized := *refund
		normalized.Allocations = append([]RefundAllocation(nil), refund.Allocations...)
		refund = &normalized
		refund.OperationID = strings.ToLower(refund.OperationID)
		refund.Receiver = strings.ToLower(refund.Receiver)
		for i := range refund.Allocations {
			a := &refund.Allocations[i]
			a.ParticipantID = strings.ToLower(a.ParticipantID)
			if !isUUID(a.ParticipantID) || strings.TrimSpace(a.Item) == "" || utf8.RuneCountInString(a.Item) > 120 || a.AmountMinor <= 0 {
				return nil, ErrValidation
			}
		}
		if c := refund.Conversion; c != nil && (!isSupportedCurrency(c.Currency) || c.AmountMinor <= 0 || strings.TrimSpace(c.Basis) == "" || utf8.RuneCountInString(c.Basis) > 240) {
			return nil, ErrValidation
		}
	}
	r, ok := s.repo.(refundRepository)
	if !ok {
		return nil, ErrSettlementSummaryUnavailable
	}
	return r.ExpenseRefunds(ctx, user, tripID, expenseID, refund)
}

// ConsumeRefund checks each subtraction before applying it so accumulated amounts
// cannot overflow. Callers pass transaction-local copies of the original limits.
func ConsumeRefund(remaining *int64, shares map[string]int64, refund ExpenseRefund) error {
	for _, a := range refund.Allocations {
		if a.AmountMinor <= 0 || a.AmountMinor > *remaining || a.AmountMinor > shares[a.ParticipantID] {
			return ErrValidation
		}
		*remaining -= a.AmountMinor
		shares[a.ParticipantID] -= a.AmountMinor
	}
	return nil
}
