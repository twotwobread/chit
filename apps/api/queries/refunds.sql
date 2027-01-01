-- name: LockRefundExpense :one
SELECT e.amount_minor, e.currency, (e.created_by=sqlc.arg(actor)::uuid OR t.created_by=sqlc.arg(actor)::uuid)::boolean AS can_record
FROM expenses e JOIN trips t ON t.id=e.trip_id
JOIN trip_participants p ON p.trip_id=t.id AND p.user_id=sqlc.arg(actor)::uuid
WHERE e.id=sqlc.arg(expense_id)::uuid AND t.id=sqlc.arg(trip_id)::uuid
FOR UPDATE OF e;

-- name: CheckRefundLedgerOpen :exec
SELECT assert_ledger_open(event_id, trip_id) FROM expenses WHERE id=$1;

-- name: ReadExpenseRefunds :many
SELECT payload::text FROM expense_refunds WHERE expense_id=$1 ORDER BY recorded_at, operation_id;

-- name: InsertExpenseRefund :exec
INSERT INTO expense_refunds(expense_id, operation_id, created_by, payload, participant_names)
VALUES(sqlc.arg(expense_id)::uuid, sqlc.arg(operation_id)::uuid, sqlc.arg(actor)::uuid,
       sqlc.arg(payload)::text::jsonb, sqlc.arg(names)::text::jsonb);

-- name: ListRefundsForExpenses :many
SELECT expense_id::text, payload::text FROM expense_refunds
WHERE expense_id=ANY(sqlc.arg(ids)::uuid[]) ORDER BY expense_id,recorded_at,operation_id;
