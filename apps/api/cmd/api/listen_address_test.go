package main

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestLocalDevIdentityIsOnlyIncludedOnHealthEndpoints(t *testing.T) {
	next := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(http.StatusOK) })
	for _, tc := range []struct{ instance, route, want string }{
		{"", "/health", ""},
		{"fixture-instance", "/health", "fixture-instance"},
		{"fixture-instance", "/ready", "fixture-instance"},
		{"fixture-instance", "/trips", ""},
	} {
		response := httptest.NewRecorder()
		localDevIdentityHandler(next, tc.instance).ServeHTTP(response, httptest.NewRequest(http.MethodGet, tc.route, nil))
		if got := response.Header().Get("X-Chit-Local-Instance"); got != tc.want {
			t.Errorf("identity header = %q, want %q", got, tc.want)
		}
	}
}

func TestAPIListenAddressSupportsLocalLauncherWithoutChangingDefaults(t *testing.T) {
	for _, tc := range []struct{ host, port, want string }{
		{"", "", ":8080"},
		{"", "9090", ":9090"},
		{"127.0.0.1", "", "127.0.0.1:8080"},
		{"127.0.0.1", "9090", "127.0.0.1:9090"},
		{"::1", "8080", "[::1]:8080"},
	} {
		if got := apiListenAddress(tc.host, tc.port); got != tc.want {
			t.Errorf("apiListenAddress(%q, %q) = %q, want %q", tc.host, tc.port, got, tc.want)
		}
	}
}
