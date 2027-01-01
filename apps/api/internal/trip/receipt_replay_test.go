package trip

import (
	"context"
	"errors"
	"sync"
	"testing"
	"time"
)

// A single synthetic operation. The first claim pauses until the other callers
// have entered the service, so no database, image bucket or model is needed.
type fakeReviewOperationRepo struct {
	*receiptFakeRepository
	mu      sync.Mutex
	claimed bool
	started chan struct{}
	proceed chan struct{}
	saved   *CreateExpenseReceiptDraftResult
	writes  int
}

func (r *fakeReviewOperationRepo) ClaimReceiptDraftOperation(ctx context.Context, _ ReceiptDraftOperation) (*CreateExpenseReceiptDraftResult, error) {
	r.mu.Lock()
	if r.saved != nil {
		defer r.mu.Unlock()
		return r.saved, nil
	}
	if r.claimed {
		r.mu.Unlock()
		return nil, ErrReceiptOperationPending
	}
	r.claimed = true
	r.mu.Unlock()
	close(r.started)
	select {
	case <-r.proceed:
		return nil, nil
	case <-ctx.Done():
		return nil, ctx.Err()
	}
}

func (r *fakeReviewOperationRepo) RetryReceiptDraftOperation(context.Context, ReceiptDraftOperation) error {
	return nil
}

func (r *fakeReviewOperationRepo) CreateExpenseReceiptDraft(ctx context.Context, record CreateExpenseReceiptDraftRecord) (CreateExpenseReceiptDraftResult, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	saved, err := r.receiptFakeRepository.CreateExpenseReceiptDraft(ctx, record)
	if err == nil {
		r.saved = &saved
		r.writes++
	}
	return saved, err
}

type countingReviewModel struct{ calls int }

func (m *countingReviewModel) ExtractExpenseReceiptDraft(context.Context, string) (ExpenseReceiptExtraction, error) {
	m.calls++
	return ExpenseReceiptExtraction{Confidence: ExpenseReceiptConfidenceHigh}, nil
}

func TestReceiptReviewConcurrentAndLostResponseWithFakes(t *testing.T) {
	repo := &fakeReviewOperationRepo{receiptFakeRepository: &receiptFakeRepository{fakeRepository: &fakeRepository{trip: receiptValidTrip(), tripFound: true, isParticipant: true}}, started: make(chan struct{}), proceed: make(chan struct{})}
	objects := &fakeExpenseReceiptObjectStore{}
	model := &countingReviewModel{}
	svc := newReceiptTestService(repo, objects, model)
	in := CreateExpenseReceiptDraftInput{OperationKey: "synthetic", CaptureMode: ReceiptCaptureModeSplit, OCRLanguage: ReceiptOCRLanguageKorean,
		OCRTextParts: []ExpenseReceiptOCRTextPart{{Role: ReceiptImageRoleHeader, Text: "가상 상점 영수증"}, {Role: ReceiptImageRoleTotal, Text: "카드 결제 합계 1,000원"}},
		Images:       []ExpenseReceiptImageUpload{{Role: ReceiptImageRoleHeader, ContentType: "image/png", Data: receiptPNGBytes()}, {Role: ReceiptImageRoleTotal, ContentType: "image/png", Data: receiptPNGBytes()}}}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	submit := func() (CreateExpenseReceiptDraftResult, error) {
		return svc.CreateExpenseReceiptDraft(ctx, "user-1", testTripID, in)
	}
	done := make(chan error, 1)
	go func() { _, err := submit(); done <- err }()
	select {
	case <-repo.started:
	case err := <-done:
		t.Fatalf("first submission: %v", err)
	case <-ctx.Done():
		t.Fatal(ctx.Err())
	}
	duplicates := make(chan error, 4)
	for i := 0; i < 4; i++ {
		go func() { _, err := submit(); duplicates <- err }()
	}
	for i := 0; i < 4; i++ {
		if err := <-duplicates; !errors.Is(err, ErrReceiptOperationPending) {
			t.Fatalf("pending submission: %v", err)
		}
	}
	close(repo.proceed)
	if err := <-done; err != nil {
		t.Fatal(err)
	}
	replay, err := submit()
	if err != nil || replay.Draft.ID != repo.saved.Draft.ID || len(objects.uploadedObjects) != 2 || model.calls != 1 || repo.writes != 1 {
		t.Fatalf("replay error=%v uploads=%d model=%d drafts=%d", err, len(objects.uploadedObjects), model.calls, repo.writes)
	}
}
