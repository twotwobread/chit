package storage

import (
	"context"
	"encoding/json"
	"errors"

	"github.com/jackc/pgx/v5"
	"github.com/twotwobread/i-um/apps/api/internal/db"
	"github.com/twotwobread/i-um/apps/api/internal/trip"
)

// Lock membership until commit so removal cannot race a wallet operation.
func walletMember(ctx context.Context, tx pgx.Tx, user, id string) (bool, error) {
	var creator bool
	err := tx.QueryRow(ctx, `SELECT t.created_by=p.user_id FROM trip_participants p JOIN trips t ON t.id=p.trip_id WHERE p.user_id=$1 AND t.id=$2 FOR SHARE OF p,t`, user, id).Scan(&creator)
	if errors.Is(err, pgx.ErrNoRows) {
		return false, trip.ErrForbidden
	}
	return creator, err
}

func (s *Store) WalletBalances(ctx context.Context, user, id string) ([]trip.WalletBalance, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)
	if _, err := walletMember(ctx, tx, user, id); err != nil {
		return nil, err
	}
	rows, err := s.queries.WithTx(tx).ListWalletBalances(ctx, db.ListWalletBalancesParams{Actor: mustUUID(user), TripID: mustUUID(id)})
	if err != nil {
		return nil, err
	}
	out := make([]trip.WalletBalance, 0, len(rows))
	for _, r := range rows {
		var entries []trip.FundEntry
		if err := json.Unmarshal(r.FundEntries, &entries); err != nil {
			return nil, err
		}
		out = append(out, trip.WalletBalance{FundEntries: entries, FundDepositMinor: r.FundDepositMinor, FundTransferMinor: r.FundTransferMinor, FundAdjustmentMinor: r.FundAdjustmentMinor, Currency: r.Currency, PersonalMinor: r.PersonalMinor, FundMinor: r.FundMinor})
	}
	return out, tx.Commit(ctx)
}

func (s *Store) ApplyWalletTransaction(ctx context.Context, user, id string, b trip.WalletTransaction) error {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	creator, err := walletMember(ctx, tx, user, id)
	if err != nil {
		return err
	}
	if b.Kind == "adjust" && !creator {
		return trip.ErrForbidden
	}
	// Both legs of a transfer are represented by this single immutable row.
	tag, err := tx.Exec(ctx, `INSERT INTO wallet_transactions(trip_id,actor,request_id,kind,wallet_source,currency,amount_minor)
 VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING`, id, user, b.RequestID, b.Kind, b.WalletSource, b.Currency, b.AmountMinor)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		var same bool
		err = tx.QueryRow(ctx, `SELECT (kind,wallet_source,currency,amount_minor)=($4,$5,$6,$7) FROM wallet_transactions WHERE trip_id=$1 AND actor=$2 AND request_id=$3`, id, user, b.RequestID, b.Kind, b.WalletSource, b.Currency, b.AmountMinor).Scan(&same)
		if err != nil {
			return err
		}
		if !same {
			return trip.ErrConflict
		}
	} else if _, err = tx.Exec(ctx, `SELECT assert_ledger_open(NULL,$1)`, id); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

func checkWalletEdit(ctx context.Context, tx pgx.Tx, id, expense, payer string, method *string) error {
	var source *string
	var owner string
	var originalPayer *string
	err := tx.QueryRow(ctx, `SELECT wallet_source,created_by::text,payer_participant_id::text FROM expenses WHERE trip_id=$1 AND id=$2 FOR UPDATE`, id, expense).Scan(&source, &owner, &originalPayer)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil
	}
	if err == nil && owner != trip.ExpenseActor(ctx) {
		var mixed bool
		if err = tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM expense_payment_parts WHERE expense_id=$1)`, expense).Scan(&mixed); err != nil {
			return err
		}
		if mixed {
			return trip.ErrForbidden
		}
	}
	if err != nil || source == nil {
		return err
	}
	actor := trip.ExpenseActor(ctx)
	if actor == "" || (*source == "personal" && owner != actor) {
		return trip.ErrForbidden
	}
	if _, err := walletMember(ctx, tx, actor, id); err != nil {
		return err
	}
	if *source == "personal" && payer != "" && (originalPayer == nil || *originalPayer != payer) {
		return trip.ErrValidation
	}
	if method != nil && *method != "cash" {
		return trip.ErrValidation
	}
	return nil
}

func reserveExpense(ctx context.Context, tx pgx.Tx, id, user, key string, record any) (*trip.Expense, error) {
	if _, err := walletMember(ctx, tx, user, id); err != nil {
		return nil, err
	}
	payload, err := json.Marshal(record)
	if err != nil {
		return nil, err
	}
	var data []byte
	err = tx.QueryRow(ctx, `INSERT INTO wallet_expense_requests(trip_id,actor,request_id,payload) VALUES($1,$2,$3,$4)
 ON CONFLICT(trip_id,actor,request_id) DO UPDATE SET request_id=excluded.request_id
 WHERE wallet_expense_requests.payload=excluded.payload RETURNING response`, id, user, key, payload).Scan(&data)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, trip.ErrConflict
	}
	if err != nil || data == nil {
		return nil, err
	}
	var expense trip.Expense
	err = json.Unmarshal(data, &expense)
	return &expense, err
}

func finishExpense(ctx context.Context, tx pgx.Tx, id, user, key string, expense trip.Expense) error {
	// The private calculation lives only in expense_calculations; replays re-read it.
	expense.Calculation = nil
	_, err := tx.Exec(ctx, `UPDATE wallet_expense_requests SET response=$4 WHERE trip_id=$1 AND actor=$2 AND request_id=$3`, id, user, key, expense)
	return err
}

func visibleWalletSource(ctx context.Context, source *string, owner string) *string {
	if source != nil && *source == "personal" && trip.ExpenseActor(ctx) != owner {
		return nil
	}
	return source
}
