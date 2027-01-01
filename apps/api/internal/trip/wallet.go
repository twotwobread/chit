package trip

import (
	"context"
	"strings"
	"time"
	"unicode/utf8"
)

type WalletTransaction struct {
	RequestID    string
	Kind         string
	WalletSource string
	Currency     string
	AmountMinor  int64
}

type FundEntry struct {
	Kind        string     `json:"kind"`
	AmountMinor int64      `json:"amountMinor"`
	RecordedAt  *time.Time `json:"recordedAt"`
}
type WalletBalance struct {
	FundEntries         []FundEntry `json:"fundEntries"`
	FundAdjustmentMinor int64       `json:"fundAdjustmentMinor"`
	FundTransferMinor   int64       `json:"fundTransferMinor"`
	FundDepositMinor    int64       `json:"fundDepositMinor"`
	Currency            string      `json:"currency"`
	PersonalMinor       int64       `json:"personalMinor"`
	FundMinor           int64       `json:"fundMinor"`
}

type walletRepository interface {
	WalletBalances(context.Context, string, string) ([]WalletBalance, error)
	ApplyWalletTransaction(context.Context, string, string, WalletTransaction) error
}

func validRequestID(id string) bool {
	return strings.TrimSpace(id) != "" && utf8.RuneCountInString(id) <= 128
}

func walletPayment(source, method, key *string) (*string, error) {
	if key != nil && !validRequestID(*key) {
		return nil, ErrValidation
	}
	if method != nil && *method != "card" && *method != "cash" && *method != "pay" {
		return nil, ErrValidation
	}
	if source == nil {
		return method, nil
	}
	if (*source != "personal" && *source != "fund") || key == nil || (method != nil && *method != "cash") {
		return nil, ErrValidation
	}
	cash := "cash"
	return &cash, nil
}

func validateExpensePayments(parts []ExpensePaymentPart, total int64, primary string, method *string) error {
	if parts == nil {
		return nil
	}
	if len(parts) < 2 || len(parts) > 64 || parts[0].ParticipantID != primary || method != nil {
		return ErrValidation
	}
	remaining := total
	for _, part := range parts {
		if !isUUID(part.ParticipantID) || part.AmountMinor <= 0 || part.AmountMinor > remaining {
			return ErrValidation
		}
		if part.PaymentMethod != "card" && part.PaymentMethod != "cash" && part.PaymentMethod != "pay" {
			return ErrValidation
		}
		if part.WalletSource != nil && (*part.WalletSource != "personal" || part.PaymentMethod != "cash") {
			return ErrValidation
		}
		remaining -= part.AmountMinor
	}
	if remaining != 0 {
		return ErrValidation
	}
	return nil
}

func (s *Service) WalletBalances(ctx context.Context, user, id string) ([]WalletBalance, error) {
	id, err := s.authorizedTrip(ctx, user, id)
	if err != nil {
		return nil, err
	}
	repo, ok := s.repo.(walletRepository)
	if !ok {
		return nil, ErrSettlementSummaryUnavailable
	}
	return repo.WalletBalances(ctx, user, id)
}

func (s *Service) ApplyWalletTransaction(ctx context.Context, user, id string, b WalletTransaction) error {
	id, err := s.authorizedTrip(ctx, user, id)
	if err != nil {
		return err
	}
	if !validRequestID(b.RequestID) || !isSupportedCurrency(b.Currency) || (b.WalletSource != "personal" && b.WalletSource != "fund") {
		return ErrValidation
	}
	switch b.Kind {
	case "deposit":
		if b.AmountMinor <= 0 {
			return ErrValidation
		}
	case "transfer":
		if b.AmountMinor <= 0 || b.WalletSource != "personal" {
			return ErrValidation
		}
	case "adjust":
		if b.AmountMinor == 0 || b.WalletSource != "fund" {
			return ErrValidation
		}
	default:
		return ErrValidation
	}
	repo, ok := s.repo.(walletRepository)
	if !ok {
		return ErrSettlementSummaryUnavailable
	}
	return repo.ApplyWalletTransaction(ctx, user, id, b)
}

type expenseActorKey struct{}

func ExpenseActor(ctx context.Context) string {
	actor, _ := ctx.Value(expenseActorKey{}).(string)
	return actor
}
