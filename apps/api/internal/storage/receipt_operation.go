package storage

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/twotwobread/i-um/apps/api/internal/db"
	"github.com/twotwobread/i-um/apps/api/internal/trip"
)

func (s *Store) ClaimReceiptDraftOperation(ctx context.Context, op trip.ReceiptDraftOperation) (*trip.CreateExpenseReceiptDraftResult, error) {
	params := db.ClaimReceiptDraftOperationParams{TripID: mustUUID(op.TripID), UserID: mustUUID(op.UserID), OperationKey: op.Key, AttemptID: mustUUID(op.AttemptID), Fingerprint: op.Fingerprint}
	n, err := s.queries.ClaimReceiptDraftOperation(ctx, params)
	if err != nil || n == 1 {
		return nil, err
	}
	state, err := s.queries.ReadReceiptDraftOperation(ctx, db.ReadReceiptDraftOperationParams{TripID: params.TripID, UserID: params.UserID, OperationKey: op.Key})
	if err != nil {
		return nil, err
	}
	if !bytes.Equal(state.Fingerprint, op.Fingerprint) {
		return nil, trip.ErrConflict
	}
	if !state.Completed {
		return nil, trip.ErrReceiptOperationPending
	}
	if !state.DraftID.Valid {
		return nil, trip.ErrConflict
	}
	row, err := s.queries.GetExpenseReceiptDraftForUpdate(ctx, db.GetExpenseReceiptDraftForUpdateParams{TripID: params.TripID, CreatedByUserID: params.UserID, ReceiptDraftID: state.DraftID})
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, trip.ErrConflict
	}
	if err != nil {
		return nil, err
	}
	if row.Status != "draft" || !timeFromTimestamptz(row.ExpiresAt).After(time.Now()) {
		return nil, trip.ErrConflict
	}
	var extraction trip.ExpenseReceiptExtraction
	if err := json.Unmarshal(row.ExtractionJson, &extraction); err != nil {
		return nil, err
	}
	return &trip.CreateExpenseReceiptDraftResult{Draft: trip.ExpenseReceiptDraft{ID: row.ID, TripID: row.TripID, CaptureMode: trip.ReceiptCaptureMode(row.CaptureMode), ImageCount: int(row.ImageCount), ContentType: row.ContentType, ByteSize: int(row.ByteSize), Extraction: extraction, ExpiresAt: timeFromTimestamptz(row.ExpiresAt), CreatedAt: timeFromTimestamptz(row.CreatedAt)}}, nil
}

func (s *Store) RetryReceiptDraftOperation(ctx context.Context, op trip.ReceiptDraftOperation) error {
	return s.queries.RetryReceiptDraftOperation(ctx, db.RetryReceiptDraftOperationParams{TripID: mustUUID(op.TripID), UserID: mustUUID(op.UserID), OperationKey: op.Key, AttemptID: mustUUID(op.AttemptID)})
}
