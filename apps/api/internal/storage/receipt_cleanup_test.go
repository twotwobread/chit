package storage

import (
	"context"
	"errors"
	"os"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/twotwobread/i-um/apps/api/internal/trip"
)

type recoveringReceiptStore struct {
	trip.ExpenseReceiptObjectStore
	calls []trip.ExpenseReceiptObject
}

func (s *recoveringReceiptStore) DeleteObject(ctx context.Context, o trip.ExpenseReceiptObject) error {
	s.calls = append(s.calls, o)
	if _, ok := ctx.Deadline(); !ok {
		panic("missing timeout")
	}
	if len(s.calls) == 1 {
		return errors.New("transient")
	}
	return nil
}

func TestReceiptOrphanRestartAndUncertainCommit(t *testing.T) {
	url := os.Getenv("DATABASE_URL")
	if url == "" {
		t.Skip("requires isolated PostgreSQL")
	}
	ctx := context.Background()
	store, err := Open(ctx, url)
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	var userID string
	if err := store.pool.QueryRow(ctx, "INSERT INTO users (display_name) VALUES ('receipt cleanup') RETURNING id::text").Scan(&userID); err != nil {
		t.Fatal(err)
	}
	defer cleanupAuthDeletionFixture(t, store, []string{userID})
	tripID := insertAuthDeletionTrip(t, ctx, store, "receipt cleanup", userID)
	bucket := "f507-" + uuid.NewString()
	defer store.pool.Exec(ctx, "DELETE FROM storage_object_deletion_jobs WHERE bucket=$1", bucket)
	obj := trip.ExpenseReceiptObject{Role: "single", Bucket: bucket, ObjectKey: "expense-receipts/trips/" + tripID + "/drafts/single/key", Generation: "17", ContentType: "image/png", ByteSize: 96, UploadedAt: time.Now().UTC()}
	if err := store.StageReceiptUpload(ctx, obj); err != nil {
		t.Fatal(err)
	}
	record := trip.CreateExpenseReceiptDraftRecord{StagedUploads: true, TripID: tripID, CreatedByUserID: userID, CaptureMode: "single", Objects: []trip.ExpenseReceiptObject{obj}, Extraction: trip.ExpenseReceiptExtraction{Confidence: "high", Warnings: []string{}}, ExpiresAt: time.Now().Add(time.Hour)}
	if _, err := store.CreateExpenseReceiptDraft(ctx, record); err != nil {
		t.Fatal(err)
	}
	// The client receives no confirmation. Even replaying a stale job must protect the committed reference.
	if err := store.StageReceiptUpload(ctx, obj); err != nil {
		t.Fatal(err)
	}
	orphan := obj
	orphan.Generation = "18"
	if err := store.StageReceiptUpload(ctx, orphan); err != nil {
		t.Fatal(err)
	}
	record.Objects = []trip.ExpenseReceiptObject{orphan}
	record.Extraction.Confidence = "invalid"
	if _, err := store.CreateExpenseReceiptDraft(ctx, record); err == nil {
		t.Fatal("draft constraint should roll back")
	}
	restarted, err := Open(ctx, url)
	if err != nil {
		t.Fatal(err)
	}
	defer restarted.Close()
	objects := &recoveringReceiptStore{}
	for i := 0; i < 3; i++ {
		_, err := store.pool.Exec(ctx, "UPDATE storage_object_deletion_jobs SET next_attempt_at=now() WHERE bucket=$1", bucket)
		if err != nil {
			t.Fatal(err)
		}
		worked, err := restarted.ProcessReceiptCleanup(ctx, bucket, objects)
		if !worked || err != nil {
			t.Fatalf("iteration %d: worked=%v err=%v", i, worked, err)
		}
	}
	worked, err := restarted.ProcessReceiptCleanup(ctx, bucket, objects)
	if worked || err != nil {
		t.Fatalf("replayed completed cleanup: %v %v", worked, err)
	}
	if len(objects.calls) != 2 {
		t.Fatalf("got %d attempts", len(objects.calls))
	}
	for _, call := range objects.calls {
		if call.ObjectKey != orphan.ObjectKey || call.Generation != "18" {
			t.Fatal("wrong generation")
		}
	}
}

func TestUnversionedOrphanHeld(t *testing.T) {
	url := os.Getenv("DATABASE_URL")
	if url == "" {
		t.Skip("requires isolated PostgreSQL")
	}
	ctx := context.Background()
	store, err := Open(ctx, url)
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	bucket := "f507-" + uuid.NewString()
	defer store.pool.Exec(ctx, "DELETE FROM storage_object_deletion_jobs WHERE bucket=$1", bucket)
	for _, generation := range []string{"", "null"} {
		obj := trip.ExpenseReceiptObject{Bucket: bucket, ObjectKey: "expense-receipts/trips/" + uuid.NewString() + "/drafts/single/key", Generation: generation}
		if err := store.StageReceiptUpload(ctx, obj); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := store.pool.Exec(ctx, "UPDATE storage_object_deletion_jobs SET next_attempt_at=now() WHERE bucket=$1", bucket); err != nil {
		t.Fatal(err)
	}
	objects := &recoveringReceiptStore{}
	for i := 0; i < 3; i++ {
		worked, err := store.ProcessReceiptCleanup(ctx, bucket, objects)
		if err != nil || worked != (i < 2) {
			t.Fatalf("iteration %d: worked=%v err=%v", i, worked, err)
		}
	}
	var held int
	if err := store.pool.QueryRow(ctx, "SELECT count(*) FROM storage_object_deletion_jobs WHERE bucket=$1 AND status='failed' AND last_error='immutable receipt generation unavailable'", bucket).Scan(&held); err != nil {
		t.Fatal(err)
	}
	if len(objects.calls) != 0 || held != 2 {
		t.Fatalf("delete calls=%d held=%d", len(objects.calls), held)
	}
}
