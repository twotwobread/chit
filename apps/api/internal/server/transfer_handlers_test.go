package server

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/twotwobread/i-um/apps/api/internal/trip"
)

type transferTestBackend struct {
	*fakeAuthBackend
	user, id, action string
	err              error
}

func (b *transferTestBackend) UpdateTransfer(_ context.Context, user, id, action string) error {
	b.user, b.id, b.action = user, id, action
	return b.err
}
func TestPersonalTransferEndpoints(t *testing.T) {
	backend := &transferTestBackend{fakeAuthBackend: newFakeAuthBackend()}
	token := loginTestUser(t, backend.fakeAuthBackend)
	router := NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true})
	id := testUUID(441)
	for _, c := range []struct {
		action, id, token string
		err               error
		code              int
	}{
		{"sent", id, "", nil, 401},
		{"sent", "invalid", token, nil, 400},
		{"sent", id, token, trip.ErrForbidden, 403},
		{"sent", id, token, trip.ErrNotFound, 404},
		{"confirmed", id, token, trip.ErrLedgerConflict, 409},
		{"confirmed", id, token, nil, 204},
		{"sent", id, token, nil, 204},
	} {
		backend.err = c.err
		req := httptest.NewRequest(http.MethodPut, "/me/settlement-requests/"+c.id+"/"+c.action, nil)
		if c.token != "" {
			req.Header.Set("Authorization", "Bearer "+c.token)
		}
		w := httptest.NewRecorder()
		router.ServeHTTP(w, req)
		if w.Code != c.code {
			t.Fatalf("%s: got %d want %d: %s", c.action, w.Code, c.code, w.Body.String())
		}
		if c.code == 204 && (backend.user == "" || backend.id != id || backend.action != c.action || w.Body.Len() != 0) {
			t.Fatal("incorrect transition dispatch or response")
		}
	}
}
