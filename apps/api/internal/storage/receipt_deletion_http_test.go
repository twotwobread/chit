package storage

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"image"
	"image/png"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"testing"
	"time"

	"github.com/twotwobread/i-um/apps/api/internal/objectstorage"
	"github.com/twotwobread/i-um/apps/api/internal/server"
	"github.com/twotwobread/i-um/apps/api/internal/trip"
)

// Opt-in smoke against the repository's LOCAL Compose services only. No dotenv,
// cloud keys, or model provider are used; the draft fixture is already analyzed.
func TestLocalReceiptDeletionHTTP(t *testing.T) {
	if os.Getenv("CHIT_LOCAL_RECEIPT_SMOKE") != "1" {
		t.Skip("CHIT_LOCAL_RECEIPT_SMOKE=1 requires local Compose DB and MinIO")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	store, err := Open(ctx, "postgres://ium:ium@localhost:5432/ium?sslmode=disable")
	if err != nil {
		t.Fatal("open local database")
	}
	defer store.Close()
	objects, err := objectstorage.NewS3Store(ctx, objectstorage.S3Config{
		Bucket: "ium-dev-objects", Endpoint: "http://localhost:9000",
		AccessKey: "minioadmin", SecretKey: "minioadmin", ForcePathStyle: true,
	})
	if err != nil {
		t.Fatal("configure local MinIO")
	}
	defer objects.Close()
	receipts := trip.NewObjectStorageExpenseReceiptObjectStore(objects)
	api := httptest.NewServer(server.NewRouterWithConfig(store, server.Config{
		AuthTokenSecret: "local-receipt-http-test-only", AllowDevOAuth: true,
		ExpenseReceiptObjectStore: receipts,
	}))
	defer api.Close()
	client := &http.Client{Timeout: 10 * time.Second}
	token := ""
	request := func(t *testing.T, method, path, contentType string, body []byte, expected int) []byte {
		t.Helper()
		req, err := http.NewRequestWithContext(ctx, method, api.URL+path, bytes.NewReader(body))
		if err != nil {
			t.Fatal("construct local request")
		}
		req.Header.Set("Content-Type", contentType)
		if token != "" {
			req.Header.Set("Authorization", "Bearer "+token)
		}
		resp, err := client.Do(req)
		if err != nil {
			t.Fatal("local HTTP transport failure")
		}
		defer resp.Body.Close()
		data, err := io.ReadAll(resp.Body)
		if err != nil || resp.StatusCode != expected {
			t.Fatalf("%s %s: status %d, expected %d (response omitted)", method, path, resp.StatusCode, expected)
		}
		return data
	}
	loginBody := fmt.Sprintf(`{"provider":"kakao","credential":{"devSubject":"receipt-http-%d","displayName":"receipt test"}}`, time.Now().UnixNano())
	var login struct {
		User struct {
			ID string `json:"id"`
		} `json:"user"`
		Tokens struct {
			AccessToken string `json:"accessToken"`
		} `json:"tokens"`
	}
	if err := json.Unmarshal(request(t, "POST", "/auth/oauth/login", "application/json", []byte(loginBody), 200), &login); err != nil || login.User.ID == "" || login.Tokens.AccessToken == "" {
		t.Fatal("invalid dev login response")
	}
	token = login.Tokens.AccessToken
	defer cleanupAuthDeletionFixture(t, store, []string{login.User.ID})
	tripID := insertAuthDeletionTrip(t, ctx, store, "receipt HTTP regression", login.User.ID)
	insertAuthDeletionParticipant(t, ctx, store, tripID, login.User.ID, "owner", "tester", time.Now().UTC().Format(time.RFC3339))
	defer func() {
		cleanupCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_, err := store.pool.Exec(cleanupCtx, `DELETE FROM storage_object_deletion_jobs WHERE bucket = 'ium-dev-objects' AND object_key LIKE $1`, "expense-receipts/trips/"+tripID+"/%")
		if err != nil {
			t.Errorf("clean local deletion jobs: %v", err)
		}
	}()
	var imageBytes bytes.Buffer
	if err := png.Encode(&imageBytes, image.NewRGBA(image.Rect(0, 0, 16, 16))); err != nil {
		t.Fatal(err)
	}
	checkObject := func(t *testing.T, object trip.ExpenseReceiptObject, expected int) {
		t.Helper()
		url, err := receipts.SignedGetURL(ctx, object, time.Minute)
		if err != nil {
			t.Fatal("sign local object URL")
		}
		resp, err := client.Get(url.URL)
		if err != nil {
			t.Fatal("local object fetch failed (signed URL omitted)")
		}
		defer resp.Body.Close()
		if resp.StatusCode != expected {
			t.Fatalf("object HTTP status %d, expected %d", resp.StatusCode, expected)
		}
	}
	for _, operation := range []string{"attachment", "draft"} {
		t.Run(operation, func(t *testing.T) {
			var object trip.ExpenseReceiptObject
			var path string
			if operation == "attachment" {
				var expenseID string
				if err := store.pool.QueryRow(ctx, `INSERT INTO expenses (trip_id, anchor_type, expense_date, title, amount_minor, currency, payer_display_name, created_by) VALUES ($1::uuid, 'trip', current_date, 'receipt test', 100, 'KRW', 'tester', $2::uuid) RETURNING id::text`, tripID, login.User.ID).Scan(&expenseID); err != nil {
					t.Fatal(err)
				}
				path = "/trips/" + tripID + "/expenses/" + expenseID + "/receipt"
				request(t, "PUT", path, "image/png", imageBytes.Bytes(), 200)
				object, err = store.GetExpenseReceiptObject(ctx, tripID, expenseID)
			} else {
				object, err = receipts.UploadExpenseReceipt(ctx, "expense-receipts/trips/"+tripID+"/drafts/http-regression", "image/png", imageBytes.Bytes())
				object.Role = "single"
				if err == nil {
					var draft trip.CreateExpenseReceiptDraftResult
					draft, err = store.CreateExpenseReceiptDraft(ctx, trip.CreateExpenseReceiptDraftRecord{
						TripID: tripID, CreatedByUserID: login.User.ID, CaptureMode: "single",
						Objects:    []trip.ExpenseReceiptObject{object},
						Extraction: trip.ExpenseReceiptExtraction{Confidence: "high", Warnings: []string{}}, ExpiresAt: time.Now().UTC().Add(time.Hour),
					})
					path = "/trips/" + tripID + "/expense-receipt-drafts/" + draft.Draft.ID
				}
			}
			if object.ObjectKey != "" {
				defer func() {
					if err := receipts.DeleteObject(context.Background(), object); err != nil {
						t.Error("clean synthetic MinIO object")
					}
				}()
			}
			if err != nil {
				t.Fatal("prepare local receipt fixture")
			}
			if object.Generation != "" {
				t.Fatal("test requires unversioned local MinIO")
			}
			checkObject(t, object, 200)
			request(t, "DELETE", path, "application/json", nil, 204)
			checkObject(t, object, 404)
			request(t, "DELETE", path, "application/json", nil, 204)
			t.Log("DELETE 204, actual MinIO object 200 -> 404, repeated DELETE 204")
		})
	}
}
