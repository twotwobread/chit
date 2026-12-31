-- name: MyUpcomingOutings :many
SELECT e.id::text, e.title, to_char(e.start_date, 'YYYY-MM-DD')::text AS start_date, coalesce(e.start_time,'')::text AS start_time
FROM event_participants ep JOIN events e ON e.id=ep.event_id
WHERE ep.user_id=sqlc.arg(user_id)::uuid AND e.event_type='outing' AND e.status='planned' AND e.end_date>=sqlc.arg(today)::date
ORDER BY e.start_date, e.start_time NULLS LAST, e.id;
