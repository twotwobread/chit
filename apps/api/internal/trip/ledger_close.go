package trip

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
)

var ErrLedgerConflict = errors.New("ledger closed or preview requires refresh")

type LedgerTransfer struct {
	Sender      string `json:"sender"`
	Receiver    string `json:"receiver"`
	Currency    string `json:"currency"`
	AmountMinor int64  `json:"amountMinor"`
}
type LedgerPreview struct {
	CanClose  bool             `json:"canClose"`
	Closed    bool             `json:"closed"`
	Revision  string           `json:"revision"`
	Transfers []LedgerTransfer `json:"transfers"`
}
type PersonalRequest struct {
	ID          string `json:"id"`
	EventID     string `json:"eventId"`
	EventTitle  string `json:"eventTitle"`
	TripID      string `json:"tripId,omitempty"`
	Sending     bool   `json:"sending"`
	Counterpart string `json:"counterpart"`
	Currency    string `json:"currency"`
	AmountMinor int64  `json:"amountMinor"`
}
type ClosureRepository interface {
	EventClosure(context.Context, string, string, *string) (LedgerPreview, error)
	PersonalRequests(context.Context, string) ([]PersonalRequest, error)
}

func (s *Service) EventClosure(ctx context.Context, user, event string, revision *string) (LedgerPreview, error) {
	if user == "" {
		return LedgerPreview{}, ErrUnauthorized
	}
	if !isUUID(event) || (revision != nil && len(*revision) != 64) {
		return LedgerPreview{}, ErrValidation
	}
	r, ok := s.repo.(ClosureRepository)
	if !ok {
		return LedgerPreview{}, ErrSettlementSummaryUnavailable
	}
	return r.EventClosure(ctx, user, event, revision)
}
func (s *Service) PersonalRequests(ctx context.Context, user string) ([]PersonalRequest, error) {
	if user == "" {
		return nil, ErrUnauthorized
	}
	r, ok := s.repo.(ClosureRepository)
	if !ok {
		return nil, ErrSettlementSummaryUnavailable
	}
	return r.PersonalRequests(ctx, user)
}

// Fingerprint includes account identities as well as the values shown at confirmation.
func ClosureRevision(event string, summaries []SettlementCurrencySummary, accounts map[string]string) (string, error) {
	b, err := json.Marshal([]any{event, summaries, accounts})
	if err != nil {
		return "", err
	}
	hash := sha256.Sum256(b)
	return hex.EncodeToString(hash[:]), nil
}
