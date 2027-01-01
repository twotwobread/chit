package server

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestWalletEndpointsRejectUnauthorizedAndInvalidWrites(t *testing.T) {
	backend := newFakeAuthBackend()
	token := loginTestUser(t, backend)
	id := createTestTrip(t, backend, token)
	router := NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true})
	for _, tc := range []struct {
		method, path, auth, body string
		want                     int
	}{
		{http.MethodGet, "/wallet", "", "", 401},
		{http.MethodPost, "/wallet/transactions", "", "{}", 401},
		{http.MethodPost, "/wallet/transactions", token, `{"requestId":"x","kind":"deposit","walletSource":"personal","currency":"JPY","amountMinor":-1}`, 400},
		{http.MethodPost, "/wallet/transactions", token, `{"requestId":"x","kind":"transfer","walletSource":"fund","currency":"JPY","amountMinor":3}`, 400},
		{http.MethodPost, "/expenses", token, `{"walletSource":"fund","paymentMethod":"card","requestId":"x","expenseDate":"2026-06-12"}`, 400},
	} {
		r := httptest.NewRequest(tc.method, "/trips/"+id+tc.path, strings.NewReader(tc.body))
		r.Header.Set("Content-Type", "application/json")
		if tc.auth != "" {
			r.Header.Set("Authorization", "Bearer "+tc.auth)
		}
		w := httptest.NewRecorder()
		router.ServeHTTP(w, r)
		if w.Code != tc.want {
			t.Errorf("%s %s = %d, want %d: %s", tc.method, tc.path, w.Code, tc.want, w.Body.String())
		}
	}
}
