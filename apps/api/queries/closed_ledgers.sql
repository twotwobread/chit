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
SELECT sr.id::text AS id, sr.event_id::text AS event_id, e.title AS event_title, coalesce(e.trip_id::text, '')::text AS trip_id, coalesce(sender_id=sqlc.arg(user_id)::uuid,false)::boolean AS sending,
 (CASE WHEN sender_id=sqlc.arg(user_id)::uuid THEN receiver_name ELSE sender_name END)::text AS counterpart, currency, amount_minor,
 (CASE WHEN progress.confirmed_at IS NOT NULL THEN 'confirmed' WHEN progress.sent_at IS NOT NULL THEN 'sent' ELSE 'pending' END)::text AS status
FROM settlement_requests sr JOIN events e ON e.id=sr.event_id LEFT JOIN settlement_transfer_progress progress ON progress.request_id=sr.id
WHERE sender_id=sqlc.arg(user_id)::uuid OR receiver_id=sqlc.arg(user_id)::uuid
ORDER BY sr.created_at DESC, sr.id;

-- name: LockPersonalTransfer :one
SELECT coalesce(sender_id = sqlc.arg(user_id)::uuid,false)::boolean AS sending
FROM settlement_requests
WHERE id = sqlc.arg(request_id)::uuid AND sqlc.arg(user_id)::uuid IN (sender_id, receiver_id)
FOR UPDATE;

-- name: PersonalTransferStatus :one
SELECT (CASE WHEN confirmed_at IS NULL THEN 'sent' ELSE 'confirmed' END)::text AS status
FROM settlement_transfer_progress WHERE request_id = $1;

-- name: RecordTransferSent :exec
INSERT INTO settlement_transfer_progress (request_id) VALUES ($1);

-- name: RecordTransferConfirmed :exec
UPDATE settlement_transfer_progress SET confirmed_at = clock_timestamp() WHERE request_id = $1;
