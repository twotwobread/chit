package server

import (
	"github.com/twotwobread/i-um/apps/api/internal/openapi"
	"github.com/twotwobread/i-um/apps/api/internal/trip"
	"net/http"
)

func (s apiServer) GetTripWallet(w http.ResponseWriter, r *http.Request, id string) {
	user, ok := s.ledgerUser(w, r)
	if !ok {
		return
	}
	balances, err := s.trips.WalletBalances(r.Context(), user, id)
	if err != nil {
		writeQuickExpenseError(w, err)
		return
	}
	writeJSON(w, 200, map[string][]trip.WalletBalance{"balances": balances})
}

func (s apiServer) CreateWalletTransaction(w http.ResponseWriter, r *http.Request, id string) {
	user, ok := s.ledgerUser(w, r)
	if !ok {
		return
	}
	var b openapi.WalletTransaction
	if !decodeJSON(w, r, &b) {
		return
	}
	err := s.trips.ApplyWalletTransaction(r.Context(), user, id, trip.WalletTransaction{RequestID: b.RequestId, Kind: string(b.Kind), Currency: string(b.Currency), WalletSource: string(b.WalletSource), AmountMinor: b.AmountMinor})
	if err != nil {
		writeQuickExpenseError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
