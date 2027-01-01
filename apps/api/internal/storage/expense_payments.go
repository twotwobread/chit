package storage

import (
	"context"
	"errors"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/twotwobread/i-um/apps/api/internal/db"
	"github.com/twotwobread/i-um/apps/api/internal/trip"
)

func savePaymentParts(ctx context.Context, q *db.Queries, id string, parts []trip.ExpensePaymentPart) ([]trip.ExpensePaymentPart, error) {
	var saved []trip.ExpensePaymentPart
	for index, part := range parts {
		name, err := q.AddExpensePaymentPart(ctx, db.AddExpensePaymentPartParams{
			ExpenseID:     mustUUID(id),
			PartOrder:     int32(index + 1),
			ParticipantID: mustUUID(part.ParticipantID),
			AmountMinor:   part.AmountMinor,
			WalletSource:  nullableText(part.WalletSource),
			PaymentMethod: part.PaymentMethod,
		})
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, trip.ErrValidation
		}
		if err != nil {
			return nil, err
		}
		part.DisplayName = &name
		saved = append(saved, part)
	}
	return saved, nil
}

func paymentPartsByExpense(ctx context.Context, q *db.Queries, ids []pgtype.UUID) (map[string][]trip.ExpensePaymentPart, error) {
	parts := make(map[string][]trip.ExpensePaymentPart)
	if len(ids) == 0 {
		return parts, nil
	}
	rows, err := q.ListExpensePaymentParts(ctx, ids)
	if err != nil {
		return nil, err
	}
	for _, r := range rows {
		parts[r.ExpenseID] = append(parts[r.ExpenseID], trip.ExpensePaymentPart{DisplayName: optionalString(r.DisplayName), ParticipantID: r.ParticipantID, PaymentMethod: r.PaymentMethod, AmountMinor: r.AmountMinor, WalletSource: visibleWalletSource(ctx, textPtr(r.WalletSource), r.OwnerID)})
	}
	return parts, nil
}

func applyDayPaymentParts(expenses []trip.DayExpenseListItem, parts map[string][]trip.ExpensePaymentPart) {
	for i := range expenses {
		expenses[i].Payments = parts[expenses[i].ID]
	}
}

func updatePaymentParts(ctx context.Context, q *db.Queries, record trip.UpdateExpenseRecord, owner string, wallet pgtype.Text, expenseKind string) ([]trip.ExpensePaymentPart, error) {
	byID, err := paymentPartsByExpense(ctx, q, []pgtype.UUID{mustUUID(record.ExpenseID)})
	if err != nil {
		return nil, err
	}
	previous := byID[record.ExpenseID]
	if previous == nil && len(record.Payments) == 0 {
		return nil, nil
	}
	if record.ExpenseKind != nil {
		expenseKind = *record.ExpenseKind
	}
	restoringSingle := record.Payments != nil && len(record.Payments) == 0
	if expenseKind == trip.ExpenseKindPublicFund || wallet.Valid || (record.PaymentMethod != nil && !restoringSingle) {
		return nil, trip.ErrValidation
	}
	if record.Payments == nil {
		var total int64
		for _, p := range previous {
			total += p.AmountMinor
		}
		if total != record.AmountMinor || previous[0].ParticipantID != record.PayerParticipantID {
			return nil, trip.ErrValidation
		}
		return previous, nil
	}
	if owner != trip.ExpenseActor(ctx) {
		return nil, trip.ErrForbidden
	}
	if err := q.RemoveExpensePaymentParts(ctx, mustUUID(record.ExpenseID)); err != nil {
		return nil, err
	}
	if len(record.Payments) == 0 {
		return nil, nil
	}
	return savePaymentParts(ctx, q, record.ExpenseID, record.Payments)
}
