package server

import (
	"net/http"

	"github.com/twotwobread/i-um/apps/api/internal/trip"
)

func (s apiServer) ListExpenseSubmissions(w http.ResponseWriter, r *http.Request, tripID, expenseID string) {
	s.submissions(w, r, trip.SubmissionAction{TripID: tripID, ExpenseID: expenseID})
}

func (s apiServer) SubmitExpenseReply(w http.ResponseWriter, r *http.Request, tripID, expenseID string) {
	s.submissions(w, r, trip.SubmissionAction{TripID: tripID, ExpenseID: expenseID, Input: new(trip.SubmissionInput)})
}

func (s apiServer) GetSubmissionEvidence(w http.ResponseWriter, r *http.Request, tripID, expenseID, submissionID string) {
	s.submissions(w, r, trip.SubmissionAction{TripID: tripID, ExpenseID: expenseID, ID: submissionID})
}

func (s apiServer) RejectExpenseSubmission(w http.ResponseWriter, r *http.Request, tripID, expenseID, submissionID string) {
	s.submissions(w, r, trip.SubmissionAction{TripID: tripID, ExpenseID: expenseID, ID: submissionID, Reject: true})
}

func (s apiServer) submissions(w http.ResponseWriter, r *http.Request, a trip.SubmissionAction) {
	w.Header().Set("Cache-Control", "private, no-store")
	if s.auth == nil || s.trips == nil {
		writeError(w, 503, "SERVICE_UNAVAILABLE", "submissions unavailable", nil)
		return
	}
	actor, ok := s.requireAuth(w, r)
	if !ok {
		return
	}
	a.User = actor.UserID
	if a.Input != nil {
		r.Body = http.MaxBytesReader(w, r.Body, 1500000)
		if !decodeJSON(w, r, a.Input) {
			return
		}
	}
	result, err := s.trips.ExpenseSubmissions(r.Context(), a)
	if err != nil {
		writeDayExpenseMutationError(w, err)
		return
	}
	switch {
	case a.Reject || a.Input != nil:
		w.WriteHeader(http.StatusOK)
	case a.ID != "":
		writeJSON(w, 200, map[string][]byte{"evidence": result.Evidence})
	default:
		writeJSON(w, 200, result.List)
	}
}
