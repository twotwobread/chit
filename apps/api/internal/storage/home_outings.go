package storage

import (
	"context"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/twotwobread/i-um/apps/api/internal/db"
	"github.com/twotwobread/i-um/apps/api/internal/trip"
	"time"
)

func (s *Store) UpcomingOutings(ctx context.Context, user string, today time.Time) ([]trip.HomeOuting, error) {
	rows, err := s.queries.MyUpcomingOutings(ctx, db.MyUpcomingOutingsParams{UserID: mustUUID(user), Today: pgtype.Date{Time: today, Valid: true}})
	if err != nil {
		return nil, err
	}
	out := make([]trip.HomeOuting, 0, len(rows))
	for _, r := range rows {
		out = append(out, trip.HomeOuting{ID: r.EID, Title: r.Title, StartDate: r.StartDate, StartTime: r.StartTime})
	}
	return out, nil
}
