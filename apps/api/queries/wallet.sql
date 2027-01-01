-- name: ListWalletBalances :many
WITH entries AS (
 SELECT t.currency, t.kind,
 CASE WHEN t.actor=sqlc.arg(actor)::uuid AND t.wallet_source='personal'
      THEN CASE WHEN t.kind='transfer' THEN -t.amount_minor ELSE t.amount_minor END ELSE 0 END AS personal,
 CASE WHEN t.wallet_source='fund' OR t.kind='transfer' THEN t.amount_minor ELSE 0 END AS fund
 FROM wallet_transactions t
 WHERE t.trip_id=sqlc.arg(trip_id)::uuid AND (t.actor=sqlc.arg(actor)::uuid OR t.wallet_source='fund' OR t.kind='transfer')
 UNION ALL
 SELECT e.currency, 'expense'::text, CASE WHEN e.wallet_source='personal' THEN -e.amount_minor ELSE 0 END,
 CASE WHEN e.wallet_source='fund' THEN -e.amount_minor ELSE 0 END
 FROM expenses e WHERE e.trip_id=sqlc.arg(trip_id)::uuid AND
 (e.wallet_source='fund' OR (e.wallet_source='personal' AND e.created_by=sqlc.arg(actor)::uuid))
 UNION ALL
 SELECT e.currency, 'expense'::text, -p.amount_minor, 0::bigint
 FROM expenses e JOIN expense_payment_parts p ON p.expense_id=e.id
 WHERE e.trip_id=sqlc.arg(trip_id)::uuid AND e.created_by=sqlc.arg(actor)::uuid AND p.wallet_source='personal'
)
SELECT currency, sum(personal)::bigint AS personal_minor, sum(fund)::bigint AS fund_minor,
 sum(CASE WHEN kind='deposit' THEN fund ELSE 0 END)::bigint AS fund_deposit_minor,
 sum(CASE WHEN kind='transfer' THEN fund ELSE 0 END)::bigint AS fund_transfer_minor,
 sum(CASE WHEN kind='adjust' THEN fund ELSE 0 END)::bigint AS fund_adjustment_minor
FROM entries GROUP BY currency ORDER BY currency;
