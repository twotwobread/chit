package storage

import (
	"context"

	"github.com/jackc/pgx/v5/pgtype"
	"github.com/twotwobread/i-um/apps/api/internal/db"
	"github.com/twotwobread/i-um/apps/api/internal/trip"
)

// Expense calculations are private, opaque author input. They live in their own
// table so no existing expense or settlement query can read them, and every
// read is filtered by owner_user_id = viewer.

func viewerUUID(viewer string) (pgtype.UUID, bool) {
	var id pgtype.UUID
	if viewer == "" || id.Scan(viewer) != nil {
		return pgtype.UUID{}, false
	}
	return id, true
}

func ownedExpenseCalculations(ctx context.Context, queries *db.Queries, viewer string, expenseIDs []pgtype.UUID) (map[string]string, error) {
	owner, ok := viewerUUID(viewer)
	if !ok || len(expenseIDs) == 0 {
		return nil, nil
	}
	rows, err := queries.ListOwnedExpenseCalculations(ctx, db.ListOwnedExpenseCalculationsParams{OwnerUserID: owner, ExpenseIds: expenseIDs})
	if err != nil {
		return nil, err
	}
	out := make(map[string]string, len(rows))
	for _, row := range rows {
		out[row.ExpenseID] = row.Calculation
	}
	return out, nil
}

func ownedExpenseCalculation(ctx context.Context, queries *db.Queries, viewer string, expenseID string) (*string, error) {
	values, err := ownedExpenseCalculations(ctx, queries, viewer, []pgtype.UUID{mustUUID(expenseID)})
	if err != nil {
		return nil, err
	}
	if value, ok := values[expenseID]; ok {
		return &value, nil
	}
	return nil, nil
}

func applyDayExpenseCalculations(expenses []trip.DayExpenseListItem, values map[string]string) {
	for i := range expenses {
		if value, ok := values[expenses[i].ID]; ok {
			expenses[i].Calculation = &value
		}
	}
}

// insertExpenseCalculation stores a new expense's calculation owned by its creator.
func insertExpenseCalculation(ctx context.Context, queries *db.Queries, expenseID string, createdBy string, calculation *string) (*string, error) {
	if calculation == nil {
		return nil, nil
	}
	if err := queries.UpsertExpenseCalculation(ctx, db.UpsertExpenseCalculationParams{
		ExpenseID:   mustUUID(expenseID),
		OwnerUserID: mustUUID(createdBy),
		Calculation: *calculation,
	}); err != nil {
		return nil, err
	}
	value := *calculation
	return &value, nil
}

// checkExpenseCalculationReplacement rejects calculation writes from anyone but
// the expense author before the update mutates anything.
func checkExpenseCalculationReplacement(ctx context.Context, author string, replacement *string) error {
	if replacement != nil && trip.ExpenseActor(ctx) != author {
		return trip.ErrForbidden
	}
	return nil
}

func expenseArithmeticFromSplitRows(amountMinor int64, currency string, rows []db.ListExpenseSplitsByExpenseIDRow) trip.ExpenseArithmetic {
	splits := make([]trip.ExpenseArithmeticSplit, 0, len(rows))
	for _, row := range rows {
		splits = append(splits, trip.ExpenseArithmeticSplit{ParticipantID: row.ParticipantID, AmountMinor: row.AmountMinor})
	}
	return trip.ExpenseArithmetic{AmountMinor: amountMinor, Currency: currency, Splits: splits}
}

func expenseArithmeticFromSplitRecords(amountMinor int64, currency string, records []trip.CreateExpenseSplitRecord) trip.ExpenseArithmetic {
	splits := make([]trip.ExpenseArithmeticSplit, 0, len(records))
	for _, record := range records {
		splits = append(splits, trip.ExpenseArithmeticSplit{ParticipantID: record.ParticipantID, AmountMinor: record.AmountMinor})
	}
	return trip.ExpenseArithmetic{AmountMinor: amountMinor, Currency: currency, Splits: splits}
}

// applyExpenseCalculationUpdate enforces update semantics and returns the value
// visible to the acting user: an explicit replacement ("" clears) wins;
// otherwise the calculation survives only if amount, currency, and splits are
// unchanged.
func applyExpenseCalculationUpdate(ctx context.Context, queries *db.Queries, expenseID string, author string, before trip.ExpenseArithmetic, after trip.ExpenseArithmetic, replacement *string) (*string, error) {
	if err := checkExpenseCalculationReplacement(ctx, author, replacement); err != nil {
		return nil, err
	}
	switch {
	case replacement != nil && *replacement != "":
		return insertExpenseCalculation(ctx, queries, expenseID, author, replacement)
	case replacement != nil || before.Changed(after):
		if err := queries.DeleteExpenseCalculation(ctx, mustUUID(expenseID)); err != nil {
			return nil, err
		}
		return nil, nil
	default:
		return ownedExpenseCalculation(ctx, queries, trip.ExpenseActor(ctx), expenseID)
	}
}
