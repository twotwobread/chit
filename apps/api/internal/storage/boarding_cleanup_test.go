package storage

import (
	"context"
	"errors"
	"github.com/google/uuid"
	"os"
	"testing"

	"github.com/twotwobread/i-um/apps/api/internal/flight"
)

func TestBoardingCleanupRetry(t *testing.T) {
	url := os.Getenv("DATABASE_URL")
	if url == "" {
		t.Skip("requires isolated PostgreSQL")
	}
	ctx := context.Background()
	store, err := Open(ctx, url)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(store.Close)
	bucket := "test-f509-" + uuid.NewString()
	const key = "boarding-passes/trips/test/original"
	_, err = store.pool.Exec(ctx, "INSERT INTO storage_object_deletion_jobs(bucket,object_key,object_generation,reason) VALUES ($1,$2,'17','delete')", bucket, key)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		_, _ = store.pool.Exec(ctx, "DELETE FROM storage_object_deletion_jobs WHERE bucket=$1", bucket)
	})
	// Interrupt a worker after locking the job, while a second worker polls it.
	interrupted, interrupt := context.WithCancel(ctx)
	defer interrupt()
	worked, err := store.ProcessBoardingCleanup(interrupted, bucket, func(context.Context, flight.BoardingPassObject) error {
		duplicate, err := store.ProcessBoardingCleanup(ctx, bucket, func(context.Context, flight.BoardingPassObject) error {
			t.Fatal("concurrent worker claimed locked job")
			return nil
		})
		if duplicate || err != nil {
			t.Fatalf("duplicate=%v err=%v", duplicate, err)
		}
		interrupt()
		return context.Canceled
	})
	if err == nil || worked {
		t.Fatalf("interrupted job committed: worked=%v err=%v", worked, err)
	}
	restarted, err := Open(ctx, url)
	if err != nil {
		t.Fatal(err)
	}
	defer restarted.Close()
	calls := 0
	remove := func(ctx context.Context, obj flight.BoardingPassObject) error {
		calls++
		if obj.Bucket != bucket || obj.ObjectKey != key || obj.Generation == nil || *obj.Generation != "17" {
			t.Fatalf("wrong object: %+v", obj)
		}
		if calls == 1 {
			return errors.New("transient")
		}
		return nil
	}
	for _, want := range []string{"pending", "succeeded"} {
		worked, err := restarted.ProcessBoardingCleanup(ctx, bucket, remove)
		if err != nil || !worked {
			t.Fatalf("worked=%v err=%v", worked, err)
		}
		var status string
		err = store.pool.QueryRow(ctx, "SELECT status FROM storage_object_deletion_jobs WHERE bucket=$1", bucket).Scan(&status)
		if err != nil || status != want {
			t.Fatalf("status=%s want=%s err=%v", status, want, err)
		}
		_, err = store.pool.Exec(ctx, "UPDATE storage_object_deletion_jobs SET next_attempt_at=now() WHERE bucket=$1", bucket)
		if err != nil {
			t.Fatal(err)
		}
	}
	worked, err = restarted.ProcessBoardingCleanup(ctx, bucket, remove)
	if err != nil || worked {
		t.Fatalf("completed job reclaimed: %v %v", worked, err)
	}
	if calls != 2 {
		t.Fatalf("calls=%d", calls)
	}
}
