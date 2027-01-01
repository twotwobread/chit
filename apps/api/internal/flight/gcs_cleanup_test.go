package flight

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"

	"cloud.google.com/go/storage"
	"google.golang.org/api/option"
)

func TestGCSCleanupTargetsOnlyRecordedGeneration(t *testing.T) {
	var requests atomic.Int32
	endpoint := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		requests.Add(1)
		if r.Method != "DELETE" || r.URL.Query().Get("generation") != "17" {
			t.Errorf("unexpected request %s %s", r.Method, r.URL)
		}
		http.Error(w, "missing", http.StatusNotFound)
	}))
	defer endpoint.Close()
	ctx := context.Background()
	client, err := storage.NewClient(ctx, option.WithEndpoint(endpoint.URL), option.WithoutAuthentication())
	if err != nil {
		t.Fatal(err)
	}
	defer client.Close()
	s := GCSBoardingPassObjectStore{client: client, bucket: "fixture"}
	obj := BoardingPassObject{Bucket: "fixture", ObjectKey: "boarding-passes/trips/old"}
	for _, invalid := range []string{"", "bad", "0", "-1"} {
		obj.Generation = &invalid
		if err := s.DeleteObject(ctx, obj); !errors.Is(err, ErrValidation) {
			t.Fatalf("generation %q: %v", invalid, err)
		}
	}
	generation := "17"
	obj.Generation = &generation
	if err := s.DeleteObject(ctx, obj); err != nil {
		t.Fatal(err)
	}
	if requests.Load() != 1 {
		t.Fatalf("requests=%d", requests.Load())
	}
}
