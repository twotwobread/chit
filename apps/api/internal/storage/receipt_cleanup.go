package storage

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/twotwobread/i-um/apps/api/internal/db"
	"github.com/twotwobread/i-um/apps/api/internal/trip"
)

func receiptReleaseParams(o trip.ExpenseReceiptObject) db.ReleaseReceiptUploadParams {
	return db.ReleaseReceiptUploadParams{Bucket: o.Bucket, ObjectKey: o.ObjectKey, Generation: pgtype.Text{String: o.Generation, Valid: o.Generation != ""}}
}

func (s *Store) StageReceiptUpload(ctx context.Context, o trip.ExpenseReceiptObject) error {
	return s.queries.StageReceiptUpload(ctx, db.StageReceiptUploadParams(receiptReleaseParams(o)))
}

func (s *Store) ReleaseReceiptUpload(ctx context.Context, o trip.ExpenseReceiptObject) error {
	_, err := s.queries.ReleaseReceiptUpload(ctx, receiptReleaseParams(o))
	return err
}

// Draft creation takes the same job lock and removes its jobs in the draft transaction.
// Whichever transaction wins, a referenced upload cannot be claimed by this worker.
func (s *Store) ProcessReceiptCleanup(ctx context.Context, bucket string, store trip.ExpenseReceiptObjectStore) (bool, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return false, err
	}
	defer tx.Rollback(ctx)
	q := s.queries.WithTx(tx)
	job, err := q.LockNextOrphanReceipt(ctx, bucket)
	if errors.Is(err, pgx.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	parts := strings.Split(job.ObjectKey, "/")
	var tripID uuid.UUID
	if len(parts) >= 3 {
		tripID, err = uuid.Parse(parts[2])
	}
	if err != nil || tripID == uuid.Nil {
		return false, trip.ErrValidation
	}
	identity := map[string]string{"bucket": bucket, "objectKey": job.ObjectKey}
	if job.ObjectGeneration.Valid {
		identity["generation"] = job.ObjectGeneration.String
	}
	match, err := json.Marshal([]map[string]string{identity})
	if err != nil {
		return false, err
	}
	referenced, err := q.IsReceiptUploadReferenced(ctx, db.IsReceiptUploadReferencedParams{TripID: mustUUID(tripID.String()), ObjectMatch: match})
	if err != nil {
		return false, err
	}
	if !referenced {
		cleanup, cancel := context.WithTimeout(ctx, 3*time.Second)
		err = trip.DeleteOrphanReceipt(cleanup, store, trip.ExpenseReceiptObject{Bucket: bucket, ObjectKey: job.ObjectKey, Generation: job.ObjectGeneration.String})
		cancel()
	}
	if errors.Is(err, trip.ErrReceiptGenerationUnavailable) {
		err = q.HoldOrphanReceipt(ctx, job.ID)
	} else if err != nil {
		err = q.RetryOrphanReceipt(ctx, job.ID)
	} else {
		err = q.MarkStorageObjectDeletionJobSucceeded(ctx, job.ID)
	}
	if err != nil {
		return false, err
	}
	return true, tx.Commit(ctx)
}

func (s *Store) RunReceiptCleanup(ctx context.Context, bucket string, objects trip.ExpenseReceiptObjectStore) {
	runReceiptCleanup(ctx, func() (bool, error) {
		return s.ProcessReceiptCleanup(ctx, bucket, objects)
	}, time.After)
}

// Poll on startup and drain eligible jobs before allowing a full idle interval.
func runReceiptCleanup(ctx context.Context, process func() (bool, error), after func(time.Duration) <-chan time.Time) {
	for ctx.Err() == nil {
		worked, err := process()
		if err != nil && ctx.Err() == nil {
			slog.Warn("receipt cleanup queue unavailable")
		}
		if worked && err == nil {
			continue
		}
		select {
		case <-ctx.Done():
			return
		case <-after(15 * time.Minute):
		}
	}
}
