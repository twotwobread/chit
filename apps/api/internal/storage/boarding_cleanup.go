package storage

import (
	"context"
	"errors"
	"log/slog"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/twotwobread/i-um/apps/api/internal/db"
	"github.com/twotwobread/i-um/apps/api/internal/flight"
)

// ProcessBoardingCleanup keeps the row locked through one bounded deletion.
// A stopped process releases the lock, leaving its pending job available.
func (s *Store) ProcessBoardingCleanup(ctx context.Context, bucket string, remove func(context.Context, flight.BoardingPassObject) error) (bool, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return false, err
	}
	defer tx.Rollback(ctx)
	q := s.queries.WithTx(tx)
	job, err := q.LockNextBoardingCleanup(ctx, bucket)
	if errors.Is(err, pgx.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	obj := flight.BoardingPassObject{Bucket: bucket, ObjectKey: job.ObjectKey}
	if job.ObjectGeneration.Valid {
		obj.Generation = &job.ObjectGeneration.String
	}
	deleteCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
	deleteErr := remove(deleteCtx, obj)
	cancel()
	if deleteErr != nil {
		err = q.MarkStorageObjectDeletionJobFailed(ctx, db.MarkStorageObjectDeletionJobFailedParams{JobID: job.ID, LastError: pgtype.Text{String: "boarding pass deletion failed", Valid: true}})
	} else {
		err = q.MarkStorageObjectDeletionJobSucceeded(ctx, job.ID)
	}
	if err != nil {
		return false, err
	}
	if err := tx.Commit(ctx); err != nil {
		return false, err
	}
	if deleteErr != nil {
		if job.Attempts+1 >= 5 {
			slog.Error("boarding pass cleanup exhausted", "job", uuid.UUID(job.ID.Bytes).String(), "reason", job.Reason, "status", "failed")
		} else {
			slog.Warn("boarding pass cleanup will retry", "job", uuid.UUID(job.ID.Bytes).String(), "reason", job.Reason, "status", "pending")
		}
	}
	return true, nil
}

func (s *Store) RunBoardingCleanup(ctx context.Context, bucket string, objects flight.BoardingPassObjectStore) {
	for ctx.Err() == nil {
		processed, err := s.ProcessBoardingCleanup(ctx, bucket, objects.DeleteObject)
		if err != nil && ctx.Err() == nil {
			slog.Warn("boarding pass cleanup queue unavailable")
		}
		if processed && err == nil {
			continue
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(15 * time.Minute):
		}
	}
}
