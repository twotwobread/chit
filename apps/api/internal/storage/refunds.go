package storage

import (
	"context"
	"encoding/json"
	"errors"
	"reflect"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/twotwobread/i-um/apps/api/internal/db"
	"github.com/twotwobread/i-um/apps/api/internal/trip"
)

func (s *Store) ExpenseRefunds(ctx context.Context, user, tripID, expenseID string, refund *trip.ExpenseRefund) ([]trip.ExpenseRefund, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)
	q := s.queries.WithTx(tx)
	eid, tid, actor := mustUUID(expenseID), mustUUID(tripID), mustUUID(user)
	expense, err := q.LockRefundExpense(ctx, db.LockRefundExpenseParams{ExpenseID: eid, TripID: tid, Actor: actor})
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, trip.ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	if refund != nil {
		if !expense.CanRecord {
			return nil, trip.ErrForbidden
		}
		if err = q.CheckRefundLedgerOpen(ctx, eid); err != nil {
			return nil, err
		}
	}
	rows, err := q.ReadExpenseRefunds(ctx, eid)
	if err != nil {
		return nil, err
	}
	previous := make([]trip.ExpenseRefund, 0, len(rows))
	for _, row := range rows {
		var r trip.ExpenseRefund
		if err = json.Unmarshal([]byte(row), &r); err != nil {
			return nil, err
		}
		if refund != nil && r.OperationID == refund.OperationID {
			if !reflect.DeepEqual(r, *refund) {
				return nil, trip.ErrConflict
			}
			return nil, nil
		}
		previous = append(previous, r)
	}
	if refund == nil {
		return previous, nil
	}
	people, err := q.ListTripParticipantsByTripID(ctx, tid)
	if err != nil {
		return nil, err
	}
	names := map[string]string{}
	for _, p := range people {
		names[p.ID] = p.DisplayName
	}
	if refund.Conversion != nil && refund.Conversion.Currency == expense.Currency {
		return nil, trip.ErrValidation
	}
	if err := checkRefundItemLinks(ctx, q, user, expenseID, refund.Allocations); err != nil {
		return nil, err
	}
	if names[refund.Receiver] == "" {
		return nil, trip.ErrValidation
	}
	splits, err := q.ListExpenseSplitsByExpenseID(ctx, eid)
	if err != nil {
		return nil, err
	}
	shares := map[string]int64{}
	for _, p := range splits {
		shares[p.ParticipantID] = p.AmountMinor
	}
	remaining := expense.AmountMinor
	// Previous targets may since have left the trip. Their refunds still consume principal.
	for _, r := range previous {
		for _, a := range r.Allocations {
			remaining -= a.AmountMinor
			shares[a.ParticipantID] -= a.AmountMinor
		}
	}
	if err := trip.ConsumeRefund(&remaining, shares, *refund); err != nil {
		return nil, err
	}
	snapshots := map[string]string{refund.Receiver: names[refund.Receiver]}
	for _, a := range refund.Allocations {
		if names[a.ParticipantID] == "" {
			return nil, trip.ErrValidation
		}
		snapshots[a.ParticipantID] = names[a.ParticipantID]
	}
	payload, err := json.Marshal(refund)
	if err != nil {
		return nil, err
	}
	labels, err := json.Marshal(snapshots)
	if err != nil {
		return nil, err
	}
	err = q.InsertExpenseRefund(ctx, db.InsertExpenseRefundParams{ExpenseID: eid, Actor: actor, OperationID: mustUUID(refund.OperationID), Payload: string(payload), Names: string(labels)})
	if err != nil {
		return nil, err
	}
	return nil, tx.Commit(ctx)
}

func refundsByExpense(ctx context.Context, q *db.Queries, ids []pgtype.UUID) (map[string][]trip.ExpenseRefund, error) {
	rows, err := q.ListRefundsForExpenses(ctx, ids)
	if err != nil {
		return nil, err
	}
	out := make(map[string][]trip.ExpenseRefund)
	for _, row := range rows {
		var r trip.ExpenseRefund
		if err = json.Unmarshal([]byte(row.Payload), &r); err != nil {
			return nil, err
		}
		out[row.ExpenseID] = append(out[row.ExpenseID], r)
	}
	return out, nil
}
func applyExpenseRefunds(expenses []trip.DayExpenseListItem, refunds map[string][]trip.ExpenseRefund) {
	for i := range expenses {
		expenses[i].Refunds = refunds[expenses[i].ID]
	}
}

// Saved item indices refer to the original, author-private calculation. Manual
// labels also support legacy expenses and an owner recording another author's refund.
func checkRefundItemLinks(ctx context.Context, q *db.Queries, user, id string, allocations []trip.RefundAllocation) error {
	var items []struct{ Name string }
	for _, a := range allocations {
		if a.ItemIndex == nil {
			continue
		}
		if items == nil {
			raw, err := ownedExpenseCalculation(ctx, q, user, id)
			if err != nil {
				return err
			}
			var source struct {
				Mixed struct{ Items []struct{ Name string } }
			}
			if raw == nil || json.Unmarshal([]byte(*raw), &source) != nil {
				return trip.ErrValidation
			}
			items = source.Mixed.Items
		}
		i := *a.ItemIndex
		if i < 0 || i >= len(items) || strings.TrimSpace(items[i].Name) != a.Item {
			return trip.ErrValidation
		}
	}
	return nil
}
