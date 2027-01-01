package storage

import (
	"context"
	"errors"
	"os"
	"sync/atomic"
	"testing"
	"time"

	"github.com/twotwobread/i-um/apps/api/internal/trip"
)

type operationReceiptStore struct {
	trip.ExpenseReceiptObjectStore
	uploads, bytes atomic.Int32
}

func (s *operationReceiptStore) UploadExpenseReceipt(_ context.Context, key, contentType string, data []byte) (trip.ExpenseReceiptObject, error) {
	s.uploads.Add(1)
	s.bytes.Add(int32(len(data)))
	return trip.ExpenseReceiptObject{Bucket: "synthetic", ObjectKey: key, Generation: "1", ContentType: contentType}, nil
}

type operationReceiptModel struct {
	calls            atomic.Int32
	started, release chan struct{}
}

func (m *operationReceiptModel) ExtractExpenseReceiptDraft(ctx context.Context, _ string) (trip.ExpenseReceiptExtraction, error) {
	if m.calls.Add(1) == 1 {
		close(m.started)
	}
	select {
	case <-ctx.Done():
		return trip.ExpenseReceiptExtraction{}, ctx.Err()
	case <-m.release:
		return trip.ExpenseReceiptExtraction{Confidence: "high", Warnings: []string{}}, nil
	}
}

func TestReceiptOperationConcurrentAndLostResponse(t *testing.T) {
	url := os.Getenv("DATABASE_URL")
	if url == "" {
		t.Skip("requires isolated PostgreSQL")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	store, err := Open(ctx, url)
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	var userID string
	if err := store.pool.QueryRow(ctx, "INSERT INTO users(display_name) VALUES ('synthetic') RETURNING id::text").Scan(&userID); err != nil {
		t.Fatal(err)
	}
	defer cleanupAuthDeletionFixture(t, store, []string{userID})
	tripID := insertAuthDeletionTrip(t, ctx, store, "synthetic", userID)
	insertAuthDeletionParticipant(t, ctx, store, tripID, userID, "owner", "synthetic", "2026-01-01T00:00:00Z")
	objects := &operationReceiptStore{}
	model := &operationReceiptModel{started: make(chan struct{}), release: make(chan struct{})}
	service := trip.NewService(store, trip.WithExpenseReceiptObjectStore(objects), trip.WithReceiptModelProvider(model))
	png := []byte("\x89PNG\r\n\x1a\n\x00\x00\x00\x00IHDR")
	in := trip.CreateExpenseReceiptDraftInput{OperationKey: "capture-1", CaptureMode: "split", OCRLanguage: "ko",
		OCRTextParts: []trip.ExpenseReceiptOCRTextPart{{Role: "header", Text: "가상 상점 영수증"}, {Role: "total", Text: "카드 결제 합계 1,000원"}},
		Images:       []trip.ExpenseReceiptImageUpload{{Role: "header", ContentType: "image/png", Data: png}, {Role: "total", ContentType: "image/png", Data: png}}}
	type reply struct {
		draft trip.CreateExpenseReceiptDraftResult
		err   error
	}
	first := make(chan reply, 1)
	go func() { r, e := service.CreateExpenseReceiptDraft(ctx, userID, tripID, in); first <- reply{r, e} }()
	select {
	case <-model.started:
	case r := <-first:
		t.Fatalf("first submission failed: %v", r.err)
	case <-ctx.Done():
		t.Fatal(ctx.Err())
	}
	duplicates := make(chan error, 4)
	for i := 0; i < 4; i++ {
		go func() { _, err := service.CreateExpenseReceiptDraft(ctx, userID, tripID, in); duplicates <- err }()
	}
	for i := 0; i < 4; i++ {
		if err := <-duplicates; !errors.Is(err, trip.ErrReceiptOperationPending) {
			t.Fatalf("in flight: %v", err)
		}
	}
	close(model.release)
	result := <-first
	if result.err != nil {
		t.Fatal(result.err)
	}
	replay, err := service.CreateExpenseReceiptDraft(ctx, userID, tripID, in)
	if err != nil || replay.Draft.ID != result.draft.Draft.ID {
		t.Fatalf("lost response replay: %v", err)
	}
	var count int
	if err := store.pool.QueryRow(ctx, "SELECT count(*) FROM expense_receipt_drafts WHERE trip_id=$1", tripID).Scan(&count); err != nil {
		t.Fatal(err)
	}
	if objects.uploads.Load() != 2 || model.calls.Load() != 1 || count != 1 {
		t.Fatal("duplicate effects")
	}
	t.Logf("submissions=6 blocked=4 returned_existing=1 model_calls=%d uploads=%d uploaded_bytes=%d drafts=%d", model.calls.Load(), objects.uploads.Load(), objects.bytes.Load(), count)
	changed := in
	changed.OCRTextParts = append([]trip.ExpenseReceiptOCRTextPart(nil), in.OCRTextParts...)
	changed.OCRTextParts[1].Text = "카드 결제 합계 2,000원"
	if _, err := service.CreateExpenseReceiptDraft(ctx, userID, tripID, changed); !errors.Is(err, trip.ErrConflict) {
		t.Fatalf("changed payload: %v", err)
	}
	if _, err := store.CancelExpenseReceiptDraft(ctx, tripID, userID, replay.Draft.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := service.CreateExpenseReceiptDraft(ctx, userID, tripID, in); !errors.Is(err, trip.ErrConflict) {
		t.Fatalf("cancelled replay: %v", err)
	}
	in.OperationKey = "new-capture"
	if _, err := service.CreateExpenseReceiptDraft(ctx, userID, tripID, in); err != nil {
		t.Fatal(err)
	}
	// Compare legacy request behavior with the same images and submission count.
	in.OperationKey = ""
	beforeCalls, beforeBytes := model.calls.Load(), objects.bytes.Load()
	for i := 0; i < 6; i++ {
		if _, err := service.CreateExpenseReceiptDraft(ctx, userID, tripID, in); err != nil {
			t.Fatal(err)
		}
	}
	if model.calls.Load()-beforeCalls != 6 || objects.bytes.Load()-beforeBytes != 192 {
		t.Fatal("legacy comparison mismatch")
	}
	t.Logf("unkeyed baseline submissions=6 blocked=0 model_calls=%d uploaded_bytes=%d", model.calls.Load()-beforeCalls, objects.bytes.Load()-beforeBytes)

}
