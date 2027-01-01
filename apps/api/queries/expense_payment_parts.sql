-- name: ListExpensePaymentParts :many
SELECT part.expense_id::text AS expense_id, part.participant_snapshot_id::text AS participant_id,
       COALESCE(p.display_name, part.display_name)::text AS display_name,
       (p.id IS NOT NULL)::boolean AS participant_live, part.payment_method, part.wallet_source, part.amount_minor,
       e.created_by::text AS owner_id
FROM expense_payment_parts part
JOIN expenses e ON e.id = part.expense_id
LEFT JOIN trip_participants p ON p.id = part.participant_id
WHERE part.expense_id = ANY(sqlc.arg(expense_ids)::uuid[])
ORDER BY part.expense_id, part.part_order;

-- name: RemoveExpensePaymentParts :exec
DELETE FROM expense_payment_parts WHERE expense_id = $1;

-- name: AddExpensePaymentPart :one
INSERT INTO expense_payment_parts(expense_id, part_order, participant_id, participant_snapshot_id, display_name, payment_method, wallet_source, amount_minor)
SELECT e.id, sqlc.arg(part_order)::integer, p.id, p.id, p.display_name, sqlc.arg(payment_method)::text, sqlc.narg(wallet_source)::text, sqlc.arg(amount_minor)::bigint
FROM expenses e JOIN trip_participants p ON p.trip_id=e.trip_id
WHERE e.id=sqlc.arg(expense_id)::uuid AND p.id=sqlc.arg(participant_id)::uuid
  AND (sqlc.narg(wallet_source)::text IS NULL OR p.user_id=e.created_by)
RETURNING display_name;
