package server

import (
	"errors"
	"github.com/twotwobread/i-um/apps/api/internal/openapi"
	"github.com/twotwobread/i-um/apps/api/internal/trip"
	"net/http"
)

func (s apiServer) ledgerUser(w http.ResponseWriter, r *http.Request) (string, bool) {
	if s.auth == nil || s.trips == nil {
		writeError(w, 503, "SERVICE_UNAVAILABLE", "ledger unavailable", nil)
		return "", false
	}
	a, ok := s.requireAuth(w, r)
	return a.UserID, ok
}
func (s apiServer) PreviewLedgerClose(w http.ResponseWriter, r *http.Request, event string) {
	u, ok := s.ledgerUser(w, r)
	if !ok {
		return
	}
	p, err := s.trips.EventClosure(r.Context(), u, event, nil)
	if err != nil {
		writeTripSettlementError(w, err)
		return
	}
	writeJSON(w, 200, p)
}
func (s apiServer) CloseLedger(w http.ResponseWriter, r *http.Request, event string) {
	u, ok := s.ledgerUser(w, r)
	if !ok {
		return
	}
	var b openapi.CloseLedgerJSONBody
	if !decodeJSON(w, r, &b) {
		return
	}
	_, err := s.trips.EventClosure(r.Context(), u, event, &b.Revision)
	if errors.Is(err, trip.ErrLedgerConflict) {
		writeError(w, 409, "LEDGER_CHANGED", "정산 금액이 바뀌었어요. 다시 확인해주세요.", nil)
		return
	}
	if err != nil {
		writeTripSettlementError(w, err)
		return
	}
	w.WriteHeader(204)
}
func (s apiServer) ListMySettlementRequests(w http.ResponseWriter, r *http.Request) {
	u, ok := s.ledgerUser(w, r)
	if !ok {
		return
	}
	rows, err := s.trips.PersonalRequests(r.Context(), u)
	if err != nil {
		writeTripSettlementError(w, err)
		return
	}
	writeJSON(w, 200, rows)
}
func (s apiServer) ListMyUpcomingOutings(w http.ResponseWriter, r *http.Request, params openapi.ListMyUpcomingOutingsParams) {
	u, ok := s.ledgerUser(w, r)
	if !ok {
		return
	}
	out, err := s.trips.UpcomingOutings(r.Context(), u, params.Today)
	if err != nil {
		writeTripDetailError(w, err)
		return
	}
	writeJSON(w, 200, out)
}

func writeClosedLedger(w http.ResponseWriter, err error) bool {
	var dbErr interface{ SQLState() string }
	if errors.As(err, &dbErr) && dbErr.SQLState() == "P0441" {
		writeError(w, 409, "LEDGER_CLOSED", "마감한 장부는 변경할 수 없어요.", nil)
		return true
	}
	return false
}

func (s apiServer) MarkSettlementSent(w http.ResponseWriter, r *http.Request, id string) {
	s.recordTransfer(w, r, id, "sent")
}
func (s apiServer) ConfirmSettlementReceipt(w http.ResponseWriter, r *http.Request, id string) {
	s.recordTransfer(w, r, id, "confirmed")
}
func (s apiServer) recordTransfer(w http.ResponseWriter, r *http.Request, id, action string) {
	user, ok := s.ledgerUser(w, r)
	if !ok {
		return
	}
	err := s.trips.UpdateTransfer(r.Context(), user, id, action)
	if errors.Is(err, trip.ErrLedgerConflict) {
		writeError(w, 409, "TRANSFER_NOT_SENT", "아직 보낸 기록이 없어요.", nil)
		return
	}
	if err != nil {
		writeTripSettlementError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
