package server

import (
	"net/http"

	"github.com/twotwobread/i-um/apps/api/internal/trip"
)

func (s apiServer) ListExpenseRefunds(w http.ResponseWriter, r *http.Request, tripID, expenseID string) {
	s.expenseRefunds(w, r, tripID, expenseID, false)
}
func (s apiServer) RecordExpenseRefund(w http.ResponseWriter, r *http.Request, tripID, expenseID string) {
	s.expenseRefunds(w, r, tripID, expenseID, true)
}
func (s apiServer) expenseRefunds(w http.ResponseWriter, r *http.Request, tripID, expenseID string, record bool) {
	if s.trips == nil || s.auth == nil {
		writeError(w, 503, "SERVICE_UNAVAILABLE", "refunds unavailable", nil)
		return
	}
	actor, ok := s.requireAuth(w, r)
	if !ok {
		return
	}
	var refund *trip.ExpenseRefund
	if record {
		refund = new(trip.ExpenseRefund)
		r.Body = http.MaxBytesReader(w, r.Body, 128<<10)
		if !decodeJSON(w, r, refund) {
			return
		}
	}
	result, err := s.trips.ExpenseRefunds(r.Context(), actor.UserID, tripID, expenseID, refund)
	if err != nil {
		writeDayExpenseMutationError(w, err)
		return
	}
	if record {
		w.WriteHeader(http.StatusOK)
		return
	}
	writeJSON(w, http.StatusOK, result)
}
