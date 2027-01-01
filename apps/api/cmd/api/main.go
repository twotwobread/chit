package main

import (
	"context"
	"errors"
	"fmt"
	"log"
	"net"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"
	_ "time/tzdata" // embed IANA timezone data for minimal Cloud Run runtimes

	"github.com/twotwobread/i-um/apps/api/internal/auth"
	"github.com/twotwobread/i-um/apps/api/internal/flight"
	"github.com/twotwobread/i-um/apps/api/internal/objectstorage"
	"github.com/twotwobread/i-um/apps/api/internal/server"
	"github.com/twotwobread/i-um/apps/api/internal/storage"
	"github.com/twotwobread/i-um/apps/api/internal/trip"
)

func main() {
	if err := run(); err != nil {
		log.Fatal(err)
	}
}

type objectStorageEnvConfig struct {
	Provider       string
	Bucket         string
	Endpoint       string
	PublicEndpoint string
	AccessKey      string
	SecretKey      string
	Region         string
	ForcePathStyle bool
}

type gcsObjectStoreEnvConfig struct {
	Bucket            string
	SigningAccessID   string
	SigningPrivateKey string
}

func firstNonEmpty(values ...string) string {
	for _, value := range values {
		if strings.TrimSpace(value) != "" {
			return strings.TrimSpace(value)
		}
	}
	return ""
}

func objectStorageConfigFromEnv() objectStorageEnvConfig {
	return objectStorageEnvConfig{
		Provider:       strings.ToLower(firstNonEmpty(os.Getenv("OBJECT_STORAGE_PROVIDER"))),
		Bucket:         firstNonEmpty(os.Getenv("OBJECT_STORAGE_BUCKET"), os.Getenv("GCS_BUCKET")),
		Endpoint:       firstNonEmpty(os.Getenv("OBJECT_STORAGE_ENDPOINT")),
		PublicEndpoint: firstNonEmpty(os.Getenv("OBJECT_STORAGE_PUBLIC_ENDPOINT")),
		AccessKey:      firstNonEmpty(os.Getenv("OBJECT_STORAGE_ACCESS_KEY")),
		SecretKey:      firstNonEmpty(os.Getenv("OBJECT_STORAGE_SECRET_KEY")),
		Region:         firstNonEmpty(os.Getenv("OBJECT_STORAGE_REGION")),
		ForcePathStyle: objectStorageBoolFromEnv("OBJECT_STORAGE_FORCE_PATH_STYLE", true),
	}
}

func objectStorageBoolFromEnv(name string, defaultValue bool) bool {
	value := strings.ToLower(strings.TrimSpace(os.Getenv(name)))
	if value == "" {
		return defaultValue
	}
	switch value {
	case "1", "true", "t", "yes", "y", "on":
		return true
	case "0", "false", "f", "no", "n", "off":
		return false
	default:
		return defaultValue
	}
}

func objectStorageProvider(config objectStorageEnvConfig) string {
	provider := strings.ToLower(strings.TrimSpace(config.Provider))
	if provider != "" {
		return provider
	}
	if config.Endpoint != "" || config.AccessKey != "" || config.SecretKey != "" {
		return "minio"
	}
	if config.Bucket != "" {
		return "gcs"
	}
	return ""
}

func boardingPassGCSConfigFromEnv() gcsObjectStoreEnvConfig {
	return gcsObjectStoreEnvConfig{
		Bucket:            firstNonEmpty(os.Getenv("BOARDING_PASS_GCS_BUCKET"), os.Getenv("OBJECT_STORAGE_BUCKET"), os.Getenv("GCS_BUCKET")),
		SigningAccessID:   firstNonEmpty(os.Getenv("BOARDING_PASS_GCS_SIGNING_ACCESS_ID"), os.Getenv("GCS_SIGNING_ACCESS_ID")),
		SigningPrivateKey: firstNonEmpty(os.Getenv("BOARDING_PASS_GCS_SIGNING_PRIVATE_KEY"), os.Getenv("GCS_SIGNING_PRIVATE_KEY")),
	}
}

func expenseReceiptGCSConfigFromEnv() gcsObjectStoreEnvConfig {
	return gcsObjectStoreEnvConfig{
		Bucket:            firstNonEmpty(os.Getenv("EXPENSE_RECEIPT_GCS_BUCKET"), os.Getenv("OBJECT_STORAGE_BUCKET"), os.Getenv("GCS_BUCKET")),
		SigningAccessID:   firstNonEmpty(os.Getenv("EXPENSE_RECEIPT_GCS_SIGNING_ACCESS_ID"), os.Getenv("GCS_SIGNING_ACCESS_ID")),
		SigningPrivateKey: firstNonEmpty(os.Getenv("EXPENSE_RECEIPT_GCS_SIGNING_PRIVATE_KEY"), os.Getenv("GCS_SIGNING_PRIVATE_KEY")),
	}
}

// A launcher-owned, non-credential nonce keeps unrelated processes on the same
// port from satisfying startup probes. It is not an authentication mechanism.
func localDevIdentityHandler(next http.Handler, instance string) http.Handler {
	if instance == "" {
		return next
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/health" || r.URL.Path == "/ready" {
			w.Header().Set("X-Chit-Local-Instance", instance)
		}
		next.ServeHTTP(w, r)
	})
}

func apiListenAddress(host, port string) string {
	if port == "" {
		port = "8080"
	}
	return net.JoinHostPort(host, port)
}

func run() error {
	config := server.ConfigFromEnv()
	if err := auth.ValidateTokenManagerSecret(config.AuthTokenSecret); err != nil {
		return err
	}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	store, err := storage.Open(ctx, os.Getenv("DATABASE_URL"))
	if err != nil {
		return err
	}
	defer store.Close()

	objectStorage := objectStorageConfigFromEnv()
	var boardingBucket, receiptBucket string
	switch provider := objectStorageProvider(objectStorage); provider {
	case "", "gcs":
		boardingPassGCS := boardingPassGCSConfigFromEnv()
		if boardingPassGCS.Bucket != "" {
			boardingPassStore, err := flight.NewGCSBoardingPassObjectStore(ctx, boardingPassGCS.Bucket, boardingPassGCS.SigningAccessID, boardingPassGCS.SigningPrivateKey)
			if err != nil {
				return err
			}
			defer boardingPassStore.Close()
			boardingBucket = boardingPassGCS.Bucket
			config.BoardingPassObjectStore = boardingPassStore
		}
		expenseReceiptGCS := expenseReceiptGCSConfigFromEnv()
		if expenseReceiptGCS.Bucket != "" {
			receiptStore, err := trip.NewGCSExpenseReceiptObjectStore(ctx, expenseReceiptGCS.Bucket, expenseReceiptGCS.SigningAccessID, expenseReceiptGCS.SigningPrivateKey)
			if err != nil {
				return err
			}
			defer receiptStore.Close()
			receiptBucket = expenseReceiptGCS.Bucket
			config.ExpenseReceiptObjectStore = receiptStore
		}
	case "minio", "s3":
		sharedStore, err := objectstorage.NewS3Store(ctx, objectstorage.S3Config{
			Bucket:         objectStorage.Bucket,
			Endpoint:       objectStorage.Endpoint,
			PublicEndpoint: objectStorage.PublicEndpoint,
			AccessKey:      objectStorage.AccessKey,
			SecretKey:      objectStorage.SecretKey,
			Region:         objectStorage.Region,
			ForcePathStyle: objectStorage.ForcePathStyle,
		})
		if err != nil {
			return err
		}
		defer sharedStore.Close()
		receiptBucket = objectStorage.Bucket
		boardingBucket = objectStorage.Bucket
		config.BoardingPassObjectStore = flight.NewObjectStorageBoardingPassObjectStore(sharedStore)
		config.ExpenseReceiptObjectStore = trip.NewObjectStorageExpenseReceiptObjectStore(sharedStore)
	default:
		return fmt.Errorf("unsupported OBJECT_STORAGE_PROVIDER %q", provider)
	}

	if config.ExpenseReceiptObjectStore != nil {
		workerCtx, cancelWorker := context.WithCancel(ctx)
		done := make(chan struct{})
		go func() {
			defer close(done)
			store.RunReceiptCleanup(workerCtx, receiptBucket, config.ExpenseReceiptObjectStore)
		}()
		defer func() { cancelWorker(); <-done }()
	}
	if config.BoardingPassObjectStore != nil {
		workerCtx, cancelWorker := context.WithCancel(ctx)
		done := make(chan struct{})
		go func() {
			defer close(done)
			store.RunBoardingCleanup(workerCtx, boardingBucket, config.BoardingPassObjectStore)
		}()
		defer func() { cancelWorker(); <-done }()
	}

	addr := apiListenAddress(os.Getenv("API_LISTEN_HOST"), os.Getenv("PORT"))

	httpServer := &http.Server{
		Addr:    addr,
		Handler: localDevIdentityHandler(server.NewRouterWithConfig(store, config), os.Getenv("CHIT_LOCAL_DEV_INSTANCE")),
	}

	errCh := make(chan error, 1)
	go func() {
		log.Printf("i-um API listening on %s", addr)
		errCh <- httpServer.ListenAndServe()
	}()

	select {
	case err := <-errCh:
		if errors.Is(err, http.ErrServerClosed) {
			return nil
		}
		return err
	case <-ctx.Done():
		shutdownCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		return httpServer.Shutdown(shutdownCtx)
	}
}
