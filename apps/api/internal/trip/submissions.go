package trip

import (
	"bytes"
	"context"
	"image/jpeg"
	"strings"
	"unicode/utf8"
)

type SubmissionItem struct {
	Name     string `json:"name"`
	Quantity *int   `json:"quantity"`
}
type SubmissionInput struct {
	ID         string           `json:"id"`
	PreviousID *string          `json:"previousId,omitempty"`
	Version    int64            `json:"version"`
	Items      []SubmissionItem `json:"items"`
	Reason     string           `json:"reason"`
	Evidence   []byte           `json:"evidence,omitempty"`
}
type Submission struct {
	ID            string           `json:"id"`
	ParticipantID string           `json:"participantId"`
	Version       int64            `json:"version"`
	Items         []SubmissionItem `json:"items"`
	Reason        string           `json:"reason"`
	Status        string           `json:"status"`
	HasEvidence   bool             `json:"hasEvidence"`
}
type SubmissionList struct {
	Version     int64        `json:"version"`
	Submissions []Submission `json:"submissions"`
}
type SubmissionAction struct {
	User, TripID, ExpenseID, ID string
	Reject                      bool
	Input                       *SubmissionInput
}
type SubmissionResult struct {
	List     SubmissionList
	Evidence []byte
}
type submissionRepository interface {
	ExpenseSubmissions(context.Context, SubmissionAction) (SubmissionResult, error)
}

func (s *Service) ExpenseSubmissions(ctx context.Context, a SubmissionAction) (SubmissionResult, error) {
	if !isUUID(a.User) || !isUUID(a.TripID) || !isUUID(a.ExpenseID) || ((a.ID != "" || a.Reject) && !isUUID(a.ID)) {
		return SubmissionResult{}, ErrValidation
	}
	if a.Input != nil {
		if err := a.Input.validate(); err != nil {
			return SubmissionResult{}, err
		}
	}
	repo, ok := s.repo.(submissionRepository)
	if !ok {
		return SubmissionResult{}, ErrSettlementSummaryUnavailable
	}
	return repo.ExpenseSubmissions(ctx, a)
}
func (in *SubmissionInput) validate() error {
	in.Reason = strings.TrimSpace(in.Reason)
	if !isUUID(in.ID) || in.Version < 1 || (in.PreviousID != nil && !isUUID(*in.PreviousID)) || len(in.Items) > 64 || in.Items == nil || utf8.RuneCountInString(in.Reason) > 1000 || strings.ContainsRune(in.Reason, 0) {
		return ErrValidation
	}
	if len(in.Items) == 0 && in.Reason == "" && len(in.Evidence) == 0 {
		return ErrValidation
	}
	names := map[string]bool{}
	for i := range in.Items {
		item := &in.Items[i]
		item.Name = strings.TrimSpace(item.Name)
		if item.Name == "" || strings.ContainsRune(item.Name, 0) || utf8.RuneCountInString(item.Name) > 120 || names[item.Name] || item.Quantity == nil || *item.Quantity < 0 || *item.Quantity > 1000000 {
			return ErrValidation
		}
		names[item.Name] = true
	}
	if in.Evidence != nil {
		if len(in.Evidence) > 1<<20 {
			return ErrValidation
		}
		cfg, err := jpeg.DecodeConfig(bytes.NewReader(in.Evidence))
		if err != nil || int64(cfg.Width)*int64(cfg.Height) > 16000000 {
			return ErrValidation
		}
		if _, err := jpeg.Decode(bytes.NewReader(in.Evidence)); err != nil {
			return ErrValidation
		}
	}
	return nil
}
