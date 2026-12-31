package trip

import (
	"context"
	"time"
)

type HomeOuting struct {
	ID        string `json:"id"`
	Title     string `json:"title"`
	StartDate string `json:"startDate"`
	StartTime string `json:"startTime"`
}
type homeOutingRepository interface {
	UpcomingOutings(context.Context, string, time.Time) ([]HomeOuting, error)
}

func (s *Service) UpcomingOutings(ctx context.Context, user, today string) ([]HomeOuting, error) {
	if user == "" {
		return nil, ErrUnauthorized
	}
	date, err := time.Parse("2006-01-02", today)
	if err != nil {
		return nil, ErrValidation
	}
	r, ok := s.repo.(homeOutingRepository)
	if !ok {
		return nil, ErrNotFound
	}
	return r.UpcomingOutings(ctx, user, date)
}
