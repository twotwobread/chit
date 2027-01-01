package storage

import (
	"context"
	"errors"
	"github.com/jackc/pgx/v5"
	"github.com/twotwobread/i-um/apps/api/internal/db"
	"github.com/twotwobread/i-um/apps/api/internal/trip"
)

func (s *Store) EventClosure(ctx context.Context, user, event string, revision *string) (trip.LedgerPreview, error) {
	var p = trip.LedgerPreview{Transfers: []trip.LedgerTransfer{}}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return p, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	q := s.queries.WithTx(tx)
	eid := mustUUID(event)
	e, err := q.LockLedgerForPreview(ctx, db.LockLedgerForPreviewParams{EventID: eid, UserID: mustUUID(user)})
	if errors.Is(err, pgx.ErrNoRows) {
		return p, trip.ErrNotFound
	}
	if err != nil {
		return p, err
	}
	owner := e.CreatorID == user
	if revision != nil && !owner {
		return p, trip.ErrForbidden
	}
	p.Closed = e.Closed
	if e.Closed {
		return p, nil
	}
	if !owner {
		return p, nil
	}
	in := Store{queries: q}
	var input trip.SettlementInput
	accounts := map[string]string{}
	if e.TripID != "" {
		input, err = in.GetTripSettlementInput(ctx, e.TripID)
		if err != nil {
			return p, err
		}
		people, err := q.ListTripParticipantsByTripID(ctx, mustUUID(e.TripID))
		if err != nil {
			return p, err
		}
		for _, x := range people {
			accounts[x.ID] = x.UserID
		}
	} else {
		input, err = in.GetEventSettlementInput(ctx, event)
		if err != nil {
			return p, err
		}
		people, err := q.ListExpenseEventParticipants(ctx, eid)
		if err != nil {
			return p, err
		}
		for _, x := range people {
			accounts[x.ID] = x.UserID
		}
	}
	calc, err := trip.BuildTripSettlement(event, e.DefaultCurrency, input)
	if err != nil {
		return p, err
	}
	p.Revision, err = trip.ClosureRevision(event, calc.CurrencySummaries, accounts)
	if err != nil {
		return p, err
	}
	if revision != nil && *revision != p.Revision {
		return p, trip.ErrLedgerConflict
	}
	records := []db.SaveSettlementRequestParams{}
	for _, currency := range calc.CurrencySummaries {
		for _, x := range currency.SuggestedTransfers {
			from, to := x.FromParticipant, x.ToParticipant
			if from.ParticipantID == nil || to.ParticipantID == nil {
				return p, trip.ErrSettlementDataInconsistent
			}
			sender, hasSender := accounts[*from.ParticipantID]
			receiver, hasReceiver := accounts[*to.ParticipantID]
			if !hasSender || !hasReceiver {
				return p, trip.ErrSettlementDataInconsistent
			}
			p.Transfers = append(p.Transfers, trip.LedgerTransfer{Sender: from.DisplayName, Receiver: to.DisplayName, Currency: currency.Currency, AmountMinor: x.AmountMinor})
			records = append(records, db.SaveSettlementRequestParams{EventID: eid, SenderID: optionalUUID(sender), ReceiverID: optionalUUID(receiver), SenderName: from.DisplayName, ReceiverName: to.DisplayName, Currency: currency.Currency, AmountMinor: x.AmountMinor})
		}
	}
	p.CanClose = len(records) > 0
	if revision == nil {
		return p, nil
	}
	if !p.CanClose {
		return p, trip.ErrLedgerConflict
	}
	for _, row := range records {
		if err = q.SaveSettlementRequest(ctx, row); err != nil {
			return p, err
		}
	}
	if err = q.FreezeLedger(ctx, eid); err != nil {
		return p, err
	}
	return p, tx.Commit(ctx)
}
func (s *Store) PersonalRequests(ctx context.Context, user string) ([]trip.PersonalRequest, error) {
	rows, err := s.queries.MySettlementRequests(ctx, mustUUID(user))
	if err != nil {
		return nil, err
	}
	out := make([]trip.PersonalRequest, 0, len(rows))
	for _, r := range rows {
		out = append(out, trip.PersonalRequest{Status: r.Status, ID: r.ID, EventID: r.EventID, EventTitle: r.EventTitle, TripID: r.TripID, Sending: r.Sending, Counterpart: r.Counterpart, Currency: r.Currency, AmountMinor: r.AmountMinor})
	}
	return out, nil
}

func (s *Store) UpdateTransfer(ctx context.Context, user, id, action string) error {
	// READ COMMITTED gives the status query a fresh snapshot after acquiring the lock.
	tx, err := s.pool.BeginTx(ctx, pgx.TxOptions{IsoLevel: pgx.ReadCommitted})
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	q := s.queries.WithTx(tx)
	requestID := mustUUID(id)
	sending, err := q.LockPersonalTransfer(ctx, db.LockPersonalTransferParams{UserID: mustUUID(user), RequestID: requestID})
	if errors.Is(err, pgx.ErrNoRows) {
		return trip.ErrNotFound
	}
	if err != nil {
		return err
	}
	status, err := q.PersonalTransferStatus(ctx, requestID)
	if errors.Is(err, pgx.ErrNoRows) {
		status = "pending"
	} else if err != nil {
		return err
	}
	next, err := trip.TransferTransition(status, sending, action)
	if err != nil {
		return err
	}
	if next != status {
		if next == "sent" {
			err = q.RecordTransferSent(ctx, requestID)
		} else {
			err = q.RecordTransferConfirmed(ctx, requestID)
		}
		if err != nil {
			return err
		}
	}
	return tx.Commit(ctx)
}
