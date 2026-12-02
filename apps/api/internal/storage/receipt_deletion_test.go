package storage

import (
	"context"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgtype"
	"github.com/twotwobread/i-um/apps/api/internal/trip"
)

// Reproduces the local MinIO failure at the real repository/DB boundary:
// an unversioned attachment/draft must be removed and its deletion job committed.
func TestReceiptDeletionGeneration(t *testing.T) {
	databaseURL := os.Getenv("DATABASE_URL")
	if databaseURL == "" {
		t.Skip("DATABASE_URL is required for storage integration test")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	store, err := Open(ctx, databaseURL)
	if err != nil {
		t.Fatalf("open store: %v", err)
	}
	defer store.Close()

	for _, operation := range []string{"attachment", "draft"} {
		for _, tc := range []struct {
			name       string
			generation string
			wantError  bool
		}{
			{name: "minio_without_generation"},
			{name: "blank_generation", generation: "  "},
			{name: "gcs_generation_preserved", generation: "1730000000123456"},
			{name: "enqueue_failure_rolls_back", generation: strings.Repeat("1", 81), wantError: true},
		} {
			t.Run(operation+"/"+tc.name, func(t *testing.T) {
				var userID string
				if err := store.pool.QueryRow(ctx, `INSERT INTO users (display_name) VALUES ('receipt deletion regression') RETURNING id::text`).Scan(&userID); err != nil {
					t.Fatal(err)
				}
				defer cleanupAuthDeletionFixture(t, store, []string{userID})
				tripID := insertAuthDeletionTrip(t, ctx, store, "receipt deletion regression", userID)
				object := trip.ExpenseReceiptObject{
					Role: "single", Bucket: "receipt-regression", ObjectKey: "receipts/" + tripID,
					Generation: tc.generation, ContentType: "image/png", ByteSize: 95, UploadedAt: time.Now().UTC(),
				}
				defer func() {
					cleanupCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
					defer cancel()
					if _, err := store.pool.Exec(cleanupCtx, `DELETE FROM storage_object_deletion_jobs WHERE bucket = $1 AND object_key = $2`, object.Bucket, object.ObjectKey); err != nil {
						t.Errorf("clean deletion jobs: %v", err)
					}
				}()

				var expenseID, draftID string
				if operation == "attachment" {
					if err := store.pool.QueryRow(ctx, `
						INSERT INTO expenses (trip_id, anchor_type, expense_date, title, amount_minor, currency, payer_display_name, created_by)
						VALUES ($1::uuid, 'trip', current_date, 'receipt regression', 100, 'KRW', 'tester', $2::uuid)
						RETURNING id::text`, tripID, userID).Scan(&expenseID); err != nil {
						t.Fatal(err)
					}
					_, err = store.UpsertExpenseReceipt(ctx, trip.UpsertExpenseReceiptRecord{
						TripID: tripID, ExpenseID: expenseID, UploadedByUserID: userID, Object: object,
					})
				} else {
					var result trip.CreateExpenseReceiptDraftResult
					result, err = store.CreateExpenseReceiptDraft(ctx, trip.CreateExpenseReceiptDraftRecord{
						TripID: tripID, CreatedByUserID: userID, CaptureMode: "single",
						Objects:    []trip.ExpenseReceiptObject{object},
						Extraction: trip.ExpenseReceiptExtraction{Confidence: "high", Warnings: []string{}},
						ExpiresAt:  time.Now().UTC().Add(time.Hour),
					})
					draftID = result.Draft.ID
				}
				if err != nil {
					t.Fatalf("create receipt fixture: %v", err)
				}
				remove := func() ([]trip.ExpenseReceiptObject, error) {
					if operation == "attachment" {
						return store.ClearExpenseReceipt(ctx, tripID, expenseID)
					}
					return store.CancelExpenseReceiptDraft(ctx, tripID, userID, draftID)
				}
				objects, removeErr := remove()
				if tc.wantError {
					if removeErr == nil {
						t.Fatal("expected deletion job constraint failure")
					}
				} else {
					if removeErr != nil {
						t.Fatalf("remove receipt: %v", removeErr)
					}
					if len(objects) != 1 || objects[0].ObjectKey != object.ObjectKey || objects[0].Generation != strings.TrimSpace(tc.generation) {
						t.Fatalf("unexpected objects to delete: %#v", objects)
					}
				}

				var retained bool
				if operation == "attachment" {
					err = store.pool.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM expense_receipts WHERE expense_id = $1::uuid)`, expenseID).Scan(&retained)
				} else {
					err = store.pool.QueryRow(ctx, `SELECT status = 'draft' FROM expense_receipt_drafts WHERE id = $1::uuid`, draftID).Scan(&retained)
				}
				if err != nil || retained != tc.wantError {
					t.Fatalf("receipt state after transaction: retained=%v, err=%v", retained, err)
				}
				var count int
				if err := store.pool.QueryRow(ctx, `SELECT count(*) FROM storage_object_deletion_jobs WHERE bucket = $1 AND object_key = $2`, object.Bucket, object.ObjectKey).Scan(&count); err != nil {
					t.Fatal(err)
				}
				if tc.wantError {
					if count != 0 {
						t.Fatalf("failed transaction left %d deletion jobs", count)
					}
					return
				}
				if count != 1 {
					t.Fatalf("expected one deletion job, got %d", count)
				}
				var generation pgtype.Text
				var reason string
				if err := store.pool.QueryRow(ctx, `SELECT object_generation, reason FROM storage_object_deletion_jobs WHERE bucket = $1 AND object_key = $2`, object.Bucket, object.ObjectKey).Scan(&generation, &reason); err != nil {
					t.Fatal(err)
				}
				wantGeneration := strings.TrimSpace(tc.generation)
				if generation.Valid != (wantGeneration != "") || generation.String != wantGeneration {
					t.Fatalf("unexpected SQL generation: %#v", generation)
				}
				wantReason := "receipt_deleted"
				if operation == "draft" {
					wantReason = "receipt_draft_cancelled"
				}
				if reason != wantReason {
					t.Fatalf("deletion reason = %q, want %q", reason, wantReason)
				}
				if objects, err := remove(); err != nil || len(objects) != 0 {
					t.Fatalf("repeated removal must be a no-op: objects=%v, err=%v", objects, err)
				}
			})
		}
	}
}
