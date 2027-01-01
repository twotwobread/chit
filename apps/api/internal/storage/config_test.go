package storage

import (
	"context"
	"strings"
	"testing"
)

func TestInvalidDatabaseURLIsRedacted(t *testing.T) {
	_, err := Open(context.Background(), "postgres://fixture:marker@localhost/test?pool_max_conns=marker")
	if err == nil || strings.Contains(err.Error(), "marker") || !strings.Contains(err.Error(), "DATABASE_URL") {
		t.Fatal("expected a DATABASE_URL diagnostic without connection details")
	}
}
