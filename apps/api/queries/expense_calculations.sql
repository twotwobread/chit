-- name: UpsertExpenseCalculation :exec
INSERT INTO expense_calculations (expense_id, owner_user_id, calculation)
VALUES (sqlc.arg(expense_id)::uuid, sqlc.arg(owner_user_id)::uuid, sqlc.arg(calculation)::text)
ON CONFLICT (expense_id) DO UPDATE
SET owner_user_id = excluded.owner_user_id,
    calculation = excluded.calculation,
    updated_at = now();

-- name: DeleteExpenseCalculation :exec
DELETE FROM expense_calculations
WHERE expense_id = sqlc.arg(expense_id)::uuid;

-- name: ListOwnedExpenseCalculations :many
SELECT expense_id::text AS expense_id, calculation
FROM expense_calculations
WHERE owner_user_id = sqlc.arg(owner_user_id)::uuid
  AND expense_id = ANY(sqlc.arg(expense_ids)::uuid[]);
