package trip

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"regexp"

	"github.com/google/uuid"
)

var ErrReceiptOperationPending = errors.New("receipt operation is in progress")
var receiptOperationKeyPattern = regexp.MustCompile("^[a-zA-Z0-9._-]{1,128}$")

type ReceiptDraftOperation struct {
	TripID, UserID, Key, AttemptID string
	Fingerprint                    []byte
}

type ReceiptDraftOperations interface {
	ClaimReceiptDraftOperation(context.Context, ReceiptDraftOperation) (*CreateExpenseReceiptDraftResult, error)
	RetryReceiptDraftOperation(context.Context, ReceiptDraftOperation) error
}

func newReceiptDraftOperation(tripID, userID, key string, mode ReceiptCaptureMode, parts []ExpenseReceiptOCRTextPart, images []ExpenseReceiptImageUpload) ReceiptDraftOperation {
	h := sha256.New()
	enc := json.NewEncoder(h)
	_ = enc.Encode(mode)
	_ = enc.Encode(parts)
	for _, img := range images {
		_ = enc.Encode(img.Role)
		_ = enc.Encode(img.ContentType)
		_ = enc.Encode(sha256.Sum256(img.Data))
	}
	return ReceiptDraftOperation{TripID: tripID, UserID: userID, Key: key, AttemptID: uuid.NewString(), Fingerprint: h.Sum(nil)}
}
