-- name: LockLedgerForPreview :one
SELECT e.created_by::text AS creator_id, coalesce(e.trip_id::text, '')::text AS trip_id,
 e.default_currency, (e.ledger_closed_at IS NOT NULL)::boolean AS closed
FROM events e JOIN event_participants ep ON ep.event_id=e.id AND ep.user_id=sqlc.arg(user_id)::uuid
WHERE e.id=sqlc.arg(event_id)::uuid FOR UPDATE OF e;

-- name: FreezeLedger :exec
UPDATE events SET ledger_closed_at=now() WHERE id=sqlc.arg(event_id)::uuid;

-- name: SaveSettlementRequest :exec
INSERT INTO settlement_requests(event_id,sender_id,receiver_id,sender_name,receiver_name,currency,amount_minor)
VALUES(sqlc.arg(event_id)::uuid,sqlc.arg(sender_id)::uuid,sqlc.arg(receiver_id)::uuid,sqlc.arg(sender_name),sqlc.arg(receiver_name),sqlc.arg(currency),sqlc.arg(amount_minor));

-- name: MySettlementRequests :many
SELECT sr.id::text AS id, sr.event_id::text AS event_id, e.title AS event_title, coalesce(e.trip_id::text, '')::text AS trip_id, (sender_id=sqlc.arg(user_id)::uuid)::boolean AS sending,
 (CASE WHEN sender_id=sqlc.arg(user_id)::uuid THEN receiver_name ELSE sender_name END)::text AS counterpart, currency, amount_minor
FROM settlement_requests sr JOIN events e ON e.id=sr.event_id WHERE sender_id=sqlc.arg(user_id)::uuid OR receiver_id=sqlc.arg(user_id)::uuid
ORDER BY sr.created_at DESC, sr.id;
