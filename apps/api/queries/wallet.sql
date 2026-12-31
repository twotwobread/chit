-- name: ListWalletBalances :many
WITH entries AS (
 SELECT t.currency,
 CASE WHEN t.actor=sqlc.arg(actor)::uuid AND t.wallet_source='personal'
      THEN CASE WHEN t.kind='transfer' THEN -t.amount_minor ELSE t.amount_minor END ELSE 0 END AS personal,
 CASE WHEN t.wallet_source='fund' OR t.kind='transfer' THEN t.amount_minor ELSE 0 END AS fund
 FROM wallet_transactions t
 WHERE t.trip_id=sqlc.arg(trip_id)::uuid AND (t.actor=sqlc.arg(actor)::uuid OR t.wallet_source='fund' OR t.kind='transfer')
 UNION ALL
 SELECT e.currency, CASE WHEN e.wallet_source='personal' THEN -e.amount_minor ELSE 0 END,
 CASE WHEN e.wallet_source='fund' THEN -e.amount_minor ELSE 0 END
 FROM expenses e WHERE e.trip_id=sqlc.arg(trip_id)::uuid AND
 (e.wallet_source='fund' OR (e.wallet_source='personal' AND e.created_by=sqlc.arg(actor)::uuid))
)
SELECT currency, sum(personal)::bigint AS personal_minor, sum(fund)::bigint AS fund_minor
FROM entries GROUP BY currency ORDER BY currency;
