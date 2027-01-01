package trip

import (
	"context"
	"errors"
	"strings"
	"testing"
	"time"

	"cloud.google.com/go/storage"
)

func TestServiceCreateExpenseReceiptDraftUsesClientKoreanOCRAndDoesNotSaveExpense(t *testing.T) {
	repo := &receiptFakeRepository{fakeRepository: &fakeRepository{trip: receiptValidTrip(), tripFound: true, isParticipant: true}}
	store := &fakeExpenseReceiptObjectStore{}
	model := &fakeReceiptModelProvider{extraction: ExpenseReceiptExtraction{
		MerchantName:     stringPtr("오사카 식당"),
		ExpenseTitle:     stringPtr("오사카 식당"),
		ExpenseDate:      stringPtr("2026-07-10"),
		ExpenseTime:      stringPtr("19:30"),
		Currency:         stringPtr("JPY"),
		TotalAmountMinor: int64Ptr(18500),
		Confidence:       ExpenseReceiptConfidenceHigh,
		Warnings:         []string{},
	}}
	service := newReceiptTestService(repo, store, model)

	result, err := service.CreateExpenseReceiptDraft(context.Background(), "user-1", testTripID, CreateExpenseReceiptDraftInput{
		CaptureMode:  ReceiptCaptureModeSingle,
		OCRLanguage:  ReceiptOCRLanguageKorean,
		OCRTextParts: []ExpenseReceiptOCRTextPart{{Role: ReceiptImageRoleSingle, Text: "오사카 식당\n합계 18,500원\n카드 승인"}},
		Images:       []ExpenseReceiptImageUpload{{Role: ReceiptImageRoleSingle, ContentType: "image/png", Data: receiptPNGBytes()}},
	})
	if err != nil {
		t.Fatalf("CreateExpenseReceiptDraft returned error: %v", err)
	}

	if result.Draft.ID == "" || result.Draft.TripID != testTripID || result.Draft.CaptureMode != ReceiptCaptureModeSingle {
		t.Fatalf("unexpected draft identity: %#v", result.Draft)
	}
	if result.Draft.ImageCount != 1 || result.Draft.ByteSize != len(receiptPNGBytes()) {
		t.Fatalf("unexpected image summary: %#v", result.Draft)
	}
	if result.Draft.Extraction.TotalAmountMinor == nil || *result.Draft.Extraction.TotalAmountMinor != 18500 {
		t.Fatalf("unexpected extraction: %#v", result.Draft.Extraction)
	}
	if repo.receiptDraftRecord.TripID != testTripID || repo.receiptDraftRecord.CreatedByUserID != "user-1" {
		t.Fatalf("draft record did not preserve ownership: %#v", repo.receiptDraftRecord)
	}
	if len(repo.receiptDraftRecord.Objects) != 1 || repo.receiptDraftRecord.Objects[0].Role != ReceiptImageRoleSingle {
		t.Fatalf("draft record did not preserve image role: %#v", repo.receiptDraftRecord.Objects)
	}
	if repo.receiptDraftRecord.Objects[0].ObjectKey == "" || !strings.Contains(repo.receiptDraftRecord.Objects[0].ObjectKey, testTripID) {
		t.Fatalf("object key should be trip scoped, got %#v", repo.receiptDraftRecord.Objects[0])
	}
	if repo.quickExpenseCalled || repo.tripExpenseCalled {
		t.Fatalf("receipt draft must not auto-save an expense")
	}
	if !strings.Contains(model.ocrText, "Receipt OCR:") || !strings.Contains(model.ocrText, "합계 18,500원") {
		t.Fatalf("model did not receive client OCR text: %q", model.ocrText)
	}
}

func TestServiceCreateExpenseReceiptDraftSupportsSplitHeaderAndTotalImages(t *testing.T) {
	repo := &receiptFakeRepository{fakeRepository: &fakeRepository{trip: receiptValidTrip(), tripFound: true, isParticipant: true}}
	store := &fakeExpenseReceiptObjectStore{}
	model := &fakeReceiptModelProvider{extraction: ExpenseReceiptExtraction{
		MerchantName:     stringPtr("카페 노티드 성수"),
		ExpenseTitle:     stringPtr("카페 노티드 성수"),
		ExpenseDate:      stringPtr("2026-07-10"),
		Currency:         stringPtr("KRW"),
		TotalAmountMinor: int64Ptr(18500),
		Confidence:       ExpenseReceiptConfidenceMedium,
		Warnings:         []string{"상단/하단 분할 영수증"},
	}}
	service := newReceiptTestService(repo, store, model)

	result, err := service.CreateExpenseReceiptDraft(context.Background(), "user-1", testTripID, CreateExpenseReceiptDraftInput{
		CaptureMode: ReceiptCaptureModeSplit,
		OCRLanguage: ReceiptOCRLanguageKorean,
		OCRTextParts: []ExpenseReceiptOCRTextPart{
			{Role: ReceiptImageRoleHeader, Text: "카페 노티드 성수\n2026-07-10"},
			{Role: ReceiptImageRoleTotal, Text: "합계 18,500원\n카드 승인"},
		},
		Images: []ExpenseReceiptImageUpload{
			{Role: ReceiptImageRoleHeader, ContentType: "image/png", Data: receiptPNGBytes()},
			{Role: ReceiptImageRoleTotal, ContentType: "image/png", Data: receiptPNGBytes()},
		},
	})
	if err != nil {
		t.Fatalf("CreateExpenseReceiptDraft returned error: %v", err)
	}
	if result.Draft.CaptureMode != ReceiptCaptureModeSplit || result.Draft.ImageCount != 2 {
		t.Fatalf("unexpected split draft: %#v", result.Draft)
	}
	if len(repo.receiptDraftRecord.Objects) != 2 || repo.receiptDraftRecord.Objects[0].Role != ReceiptImageRoleHeader || repo.receiptDraftRecord.Objects[1].Role != ReceiptImageRoleTotal {
		t.Fatalf("split image roles not persisted: %#v", repo.receiptDraftRecord.Objects)
	}
	if !strings.Contains(model.ocrText, "Header OCR:") || !strings.Contains(model.ocrText, "Total OCR:") {
		t.Fatalf("split OCR prompt missing role sections: %q", model.ocrText)
	}
}

func TestServiceCreateExpenseReceiptDraftRejectsUnreadableKoreanText(t *testing.T) {
	repo := &receiptFakeRepository{fakeRepository: &fakeRepository{trip: receiptValidTrip(), tripFound: true, isParticipant: true}}
	store := &fakeExpenseReceiptObjectStore{}
	model := &fakeReceiptModelProvider{}
	service := newReceiptTestService(repo, store, model)

	_, err := service.CreateExpenseReceiptDraft(context.Background(), "user-1", testTripID, CreateExpenseReceiptDraftInput{
		CaptureMode:  ReceiptCaptureModeSingle,
		OCRLanguage:  ReceiptOCRLanguageKorean,
		OCRTextParts: []ExpenseReceiptOCRTextPart{{Role: ReceiptImageRoleSingle, Text: "오사카 식당\n메뉴 2개\n카드 승인"}},
		Images:       []ExpenseReceiptImageUpload{{Role: ReceiptImageRoleSingle, ContentType: "image/png", Data: receiptPNGBytes()}},
	})
	if !errors.Is(err, ErrReceiptTextUnreadable) {
		t.Fatalf("expected ErrReceiptTextUnreadable, got %v", err)
	}
	if len(store.uploadedObjects) != 0 || repo.receiptDraftCalled {
		t.Fatalf("unreadable text must be rejected before upload/persist")
	}
}

func TestServiceCreateExpenseReceiptDraftRejectsUnsupportedLanguage(t *testing.T) {
	repo := &receiptFakeRepository{fakeRepository: &fakeRepository{trip: receiptValidTrip(), tripFound: true, isParticipant: true}}
	store := &fakeExpenseReceiptObjectStore{}
	model := &fakeReceiptModelProvider{}
	service := newReceiptTestService(repo, store, model)

	_, err := service.CreateExpenseReceiptDraft(context.Background(), "user-1", testTripID, CreateExpenseReceiptDraftInput{
		CaptureMode:  ReceiptCaptureModeSingle,
		OCRLanguage:  "ja",
		OCRTextParts: []ExpenseReceiptOCRTextPart{{Role: ReceiptImageRoleSingle, Text: "TOTAL JPY 1850"}},
		Images:       []ExpenseReceiptImageUpload{{Role: ReceiptImageRoleSingle, ContentType: "image/png", Data: receiptPNGBytes()}},
	})
	if !errors.Is(err, ErrUnsupportedReceiptLanguage) {
		t.Fatalf("expected ErrUnsupportedReceiptLanguage, got %v", err)
	}
	if len(store.uploadedObjects) != 0 || repo.receiptDraftCalled {
		t.Fatalf("unsupported language must be rejected before upload/persist")
	}
}

func TestServiceCreateExpenseReceiptDraftRejectsInvalidModelExtractionAndDeletesUploads(t *testing.T) {
	repo := &receiptFakeRepository{fakeRepository: &fakeRepository{trip: receiptValidTrip(), tripFound: true, isParticipant: true}}
	store := &fakeExpenseReceiptObjectStore{}
	model := &fakeReceiptModelProvider{extraction: ExpenseReceiptExtraction{Confidence: "certain"}}
	service := newReceiptTestService(repo, store, model)

	_, err := service.CreateExpenseReceiptDraft(context.Background(), "user-1", testTripID, CreateExpenseReceiptDraftInput{
		CaptureMode:  ReceiptCaptureModeSingle,
		OCRLanguage:  ReceiptOCRLanguageKorean,
		OCRTextParts: []ExpenseReceiptOCRTextPart{{Role: ReceiptImageRoleSingle, Text: "오사카 식당\n합계 18,500원\n카드 승인"}},
		Images:       []ExpenseReceiptImageUpload{{Role: ReceiptImageRoleSingle, ContentType: "image/png", Data: receiptPNGBytes()}},
	})
	if !errors.Is(err, ErrReceiptExtractionInvalid) {
		t.Fatalf("expected ErrReceiptExtractionInvalid, got %v", err)
	}
	if repo.receiptDraftCalled {
		t.Fatalf("invalid extraction must not persist a draft")
	}
	if len(store.deletedObjects) != 1 || store.deletedObjects[0].ObjectKey == "" {
		t.Fatalf("uploaded object should be deleted after invalid extraction, got %#v", store.deletedObjects)
	}
}

func TestServiceCreateTripExpensePassesReviewedReceiptDraftID(t *testing.T) {
	receiptDraftID := "00000000-0000-0000-0000-000000000331"
	payerID := testUUID(2001)
	splitParticipantID := testUUID(2002)
	repo := &fakeRepository{trip: receiptValidTrip(), tripFound: true, isParticipant: true}
	_, err := newTestService(repo).CreateTripExpense(context.Background(), "user-1", testTripID, CreateTripExpenseInput{
		Title:              stringPtr("저녁"),
		ExpenseDate:        "2026-07-10",
		AmountMinor:        18500,
		PayerParticipantID: payerID,
		SplitPolicy:        ExpenseSplitPolicyEqual,
		ParticipantIDs:     []string{splitParticipantID},
		ReceiptDraftID:     &receiptDraftID,
	})
	if err != nil {
		t.Fatalf("CreateTripExpense returned error: %v", err)
	}
	if repo.tripExpenseRecord.ReceiptDraftID == nil || *repo.tripExpenseRecord.ReceiptDraftID != receiptDraftID {
		t.Fatalf("receipt draft id was not passed to repository: %#v", repo.tripExpenseRecord)
	}
}

func TestServiceCreateQuickExpensePassesReviewedReceiptDraftID(t *testing.T) {
	receiptDraftID := "00000000-0000-0000-0000-000000000332"
	payerID := testUUID(2001)
	splitParticipantID := testUUID(2002)
	itemID := testUUID(7001)
	repo := &fakeRepository{trip: receiptValidTrip(), tripFound: true, isParticipant: true, dayItem: ScheduleItem{ID: itemID}, dayItemFound: true}
	_, err := newTestService(repo).CreateQuickExpense(context.Background(), "user-1", testTripID, "2026-07-10", CreateQuickExpenseInput{
		ScheduleItemID:     stringPtr(itemID),
		AmountMinor:        18500,
		PayerParticipantID: payerID,
		SplitPolicy:        ExpenseSplitPolicyEqual,
		ParticipantIDs:     []string{payerID, splitParticipantID},
		ReceiptDraftID:     &receiptDraftID,
	})
	if err != nil {
		t.Fatalf("CreateQuickExpense returned error: %v", err)
	}
	if repo.quickExpenseRecord.ReceiptDraftID == nil || *repo.quickExpenseRecord.ReceiptDraftID != receiptDraftID {
		t.Fatalf("receipt draft id was not passed to repository: %#v", repo.quickExpenseRecord)
	}
}

type receiptFakeRepository struct {
	*fakeRepository
	receiptDraftCalled bool
	receiptDraftRecord CreateExpenseReceiptDraftRecord
	pending            map[string]time.Time
}

func (r *receiptFakeRepository) StageReceiptUpload(ctx context.Context, o ExpenseReceiptObject) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	if r.pending == nil {
		r.pending = make(map[string]time.Time)
	}
	r.pending[o.ObjectKey] = time.Now()
	return nil
}
func (r *receiptFakeRepository) ReleaseReceiptUpload(_ context.Context, o ExpenseReceiptObject) error {
	delete(r.pending, o.ObjectKey)
	return nil
}

func (r *receiptFakeRepository) CreateExpenseReceiptDraft(_ context.Context, record CreateExpenseReceiptDraftRecord) (CreateExpenseReceiptDraftResult, error) {
	r.receiptDraftCalled = true
	r.receiptDraftRecord = record
	byteSize := 0
	for _, object := range record.Objects {
		byteSize += object.ByteSize
	}
	return CreateExpenseReceiptDraftResult{Draft: ExpenseReceiptDraft{
		ID:          "draft-1",
		TripID:      record.TripID,
		CaptureMode: record.CaptureMode,
		ImageCount:  len(record.Objects),
		ByteSize:    byteSize,
		Extraction:  record.Extraction,
		ExpiresAt:   record.ExpiresAt,
		CreatedAt:   record.Objects[0].UploadedAt,
	}}, nil
}

type fakeExpenseReceiptObjectStore struct {
	uploadedObjects []ExpenseReceiptObject
	deletedObjects  []ExpenseReceiptObject
}

func (s *fakeExpenseReceiptObjectStore) UploadExpenseReceipt(_ context.Context, objectKey string, contentType string, data []byte) (ExpenseReceiptObject, error) {
	object := ExpenseReceiptObject{Bucket: "receipt-bucket", ObjectKey: objectKey, Generation: "1", ContentType: contentType, ByteSize: len(data), UploadedAt: time.Date(2026, 7, 10, 12, 0, 0, 0, time.UTC)}
	s.uploadedObjects = append(s.uploadedObjects, object)
	return object, nil
}

func (s *fakeExpenseReceiptObjectStore) DeleteObject(_ context.Context, object ExpenseReceiptObject) error {
	s.deletedObjects = append(s.deletedObjects, object)
	return nil
}

func (s *fakeExpenseReceiptObjectStore) SignedGetURL(context.Context, ExpenseReceiptObject, time.Duration) (SignedExpenseReceiptURL, error) {
	return SignedExpenseReceiptURL{}, nil
}

type fakeReceiptModelProvider struct {
	extraction ExpenseReceiptExtraction
	ocrText    string
}

func (p *fakeReceiptModelProvider) ExtractExpenseReceiptDraft(_ context.Context, ocrText string) (ExpenseReceiptExtraction, error) {
	p.ocrText = ocrText
	return p.extraction, nil
}

func newReceiptTestService(repo Repository, store ExpenseReceiptObjectStore, model ReceiptModelProvider) *Service {
	service := NewService(repo, WithExpenseReceiptObjectStore(store), WithReceiptModelProvider(model))
	service.today = func() time.Time { return time.Date(2026, 6, 21, 12, 0, 0, 0, time.UTC) }
	service.now = func() time.Time { return time.Date(2026, 7, 10, 12, 0, 0, 0, time.UTC) }
	return service
}

func receiptValidTrip() Trip {
	return Trip{ID: testTripID, StartDate: "2026-07-10", EndDate: "2026-07-13", DefaultCurrency: "JPY"}
}

func receiptPNGBytes() []byte {
	return []byte{0x89, 'P', 'N', 'G', '\r', '\n', 0x1a, '\n', 0, 0, 0, 0, 'I', 'H', 'D', 'R'}
}

func int64Ptr(value int64) *int64 {
	return &value
}

type cancellingReceiptModel struct{ cancel context.CancelFunc }

func (m cancellingReceiptModel) ExtractExpenseReceiptDraft(ctx context.Context, _ string) (ExpenseReceiptExtraction, error) {
	m.cancel()
	return ExpenseReceiptExtraction{}, ctx.Err()
}

type interruptedReceiptStore struct {
	fakeExpenseReceiptObjectStore
	failSecondUpload bool
	failures         int
	attempts         int
}

func (s *interruptedReceiptStore) UploadExpenseReceipt(ctx context.Context, key, mime string, data []byte) (ExpenseReceiptObject, error) {
	if s.failSecondUpload && len(s.uploadedObjects) == 1 {
		return ExpenseReceiptObject{}, ErrStorageUnavailable
	}
	return s.fakeExpenseReceiptObjectStore.UploadExpenseReceipt(ctx, key, mime, data)
}

func (s *interruptedReceiptStore) DeleteObject(ctx context.Context, o ExpenseReceiptObject) error {
	s.attempts++
	if ctx.Err() != nil {
		return ctx.Err()
	}
	if _, ok := ctx.Deadline(); !ok {
		return errors.New("unbounded cleanup")
	}
	if s.attempts <= s.failures {
		return ErrStorageUnavailable
	}
	return s.fakeExpenseReceiptObjectStore.DeleteObject(ctx, o)
}

func TestDraftInterruptedBeforeSave(t *testing.T) {
	for _, tc := range []struct {
		name                        string
		uploadFails                 bool
		failures, attempts, deleted int
	}{
		{"cancel during extraction", false, 0, 2, 2},
		{"partial upload", true, 0, 1, 1},
		{"temporary outage", false, 1, 3, 2},
		{"persistent outage", false, 99, 4, 0},
	} {
		t.Run(tc.name, func(t *testing.T) {
			ctx, cancel := context.WithCancel(context.Background())
			defer cancel()
			repo := &receiptFakeRepository{fakeRepository: &fakeRepository{trip: receiptValidTrip(), tripFound: true, isParticipant: true}}
			store := &interruptedReceiptStore{failSecondUpload: tc.uploadFails, failures: tc.failures}
			service := newReceiptTestService(repo, store, cancellingReceiptModel{cancel})
			_, err := service.CreateExpenseReceiptDraft(ctx, "user-1", testTripID, CreateExpenseReceiptDraftInput{
				CaptureMode: ReceiptCaptureModeSplit,
				OCRLanguage: ReceiptOCRLanguageKorean,
				OCRTextParts: []ExpenseReceiptOCRTextPart{
					{Role: ReceiptImageRoleHeader, Text: "카페 노티드 성수\n2026-07-10"},
					{Role: ReceiptImageRoleTotal, Text: "합계 18,500원\n카드 승인"},
				},
				Images: []ExpenseReceiptImageUpload{
					{Role: ReceiptImageRoleHeader, ContentType: "image/png", Data: receiptPNGBytes()},
					{Role: ReceiptImageRoleTotal, ContentType: "image/png", Data: receiptPNGBytes()},
				},
			})
			if err == nil || repo.receiptDraftCalled || store.attempts != tc.attempts || len(store.deletedObjects) != tc.deleted {
				t.Fatalf("error %v, attempts %d, deleted %d", err, store.attempts, len(store.deletedObjects))
			}
			if len(repo.pending) != len(store.uploadedObjects)-tc.deleted {
				t.Fatalf("pending count %d", len(repo.pending))
			}
			var oldest time.Duration
			for _, since := range repo.pending {
				if age := time.Since(since); age > oldest {
					oldest = age
				}
			}
			t.Logf("uploaded_bytes=%d recovered_bytes=%d pending=%d oldest_wait=%v", len(store.uploadedObjects)*len(receiptPNGBytes()), len(store.deletedObjects)*len(receiptPNGBytes()), len(repo.pending), oldest)
			for i, o := range store.deletedObjects {
				if o.ObjectKey != store.uploadedObjects[i].ObjectKey || o.ByteSize != len(receiptPNGBytes()) {
					t.Fatal("wrong object or size")
				}
			}
		})
	}
}

func TestUnversionedOrphanReceiptStaysQueued(t *testing.T) {
	for _, generation := range []string{"", " ", "null"} {
		store := &fakeExpenseReceiptObjectStore{}
		repo := &receiptFakeRepository{}
		obj := ExpenseReceiptObject{ObjectKey: "same-key", Generation: generation, ByteSize: 16}
		if err := repo.StageReceiptUpload(context.Background(), obj); err != nil {
			t.Fatal(err)
		}
		cleanupUncommittedUploads(context.Background(), repo, store, []ExpenseReceiptObject{obj})
		if len(store.deletedObjects) != 0 || len(repo.pending) != 1 {
			t.Fatalf("generation %q deleted=%d pending=%d", generation, len(store.deletedObjects), len(repo.pending))
		}
	}
}

func TestGCSReceiptDeleteRejectsMissingOrMalformedGeneration(t *testing.T) {
	store := &GCSExpenseReceiptObjectStore{client: &storage.Client{}}
	for _, gen := range []string{"", "null", "0", "-1", "invalid", "9223372036854775808"} {
		err := store.DeleteObject(context.Background(), ExpenseReceiptObject{Bucket: "bucket", ObjectKey: "key", Generation: gen})
		if !errors.Is(err, ErrReceiptGenerationUnavailable) {
			t.Fatalf("generation %q: %v", gen, err)
		}
	}
}
