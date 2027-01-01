-- name: LockSubmissionExpense :one
SELECT e.submission_version, (e.created_by=sqlc.arg(actor)::uuid)::boolean AS is_author, p.id::text AS participant_id
FROM expenses e JOIN trip_participants p ON p.trip_id=e.trip_id AND p.user_id=sqlc.arg(actor)::uuid
WHERE e.id=sqlc.arg(expense_id)::uuid AND e.trip_id=sqlc.arg(trip_id)::uuid FOR UPDATE OF e FOR SHARE OF p;

-- name: ShareSubmissionExpense :one
SELECT e.submission_version, (e.created_by=sqlc.arg(actor)::uuid)::boolean AS is_author, p.id::text AS participant_id
FROM expenses e JOIN trip_participants p ON p.trip_id=e.trip_id AND p.user_id=sqlc.arg(actor)::uuid
WHERE e.id=sqlc.arg(expense_id)::uuid AND e.trip_id=sqlc.arg(trip_id)::uuid FOR SHARE OF e, p;

-- name: ListVisibleSubmissions :many
SELECT id::text, participant_id::text, base_version, items::text, reason, status, (evidence IS NOT NULL)::boolean AS has_evidence
FROM expense_submissions WHERE expense_id=sqlc.arg(expense_id)::uuid
AND (sqlc.arg(is_author)::boolean OR participant_id=sqlc.arg(participant_id)::uuid)
ORDER BY submitted_at DESC, id;

-- name: VisibleSubmissionEvidence :one
SELECT evidence FROM expense_submissions WHERE expense_id=sqlc.arg(expense_id)::uuid AND id=sqlc.arg(id)::uuid
AND evidence IS NOT NULL AND (sqlc.arg(is_author)::boolean OR participant_id=sqlc.arg(participant_id)::uuid);

-- name: SubmissionRetryMatches :one
SELECT (participant_id=sqlc.arg(participant_id)::uuid AND base_version=sqlc.arg(version) AND items=sqlc.arg(items)::text::jsonb
AND reason=sqlc.arg(reason) AND evidence IS NOT DISTINCT FROM sqlc.narg(evidence)::bytea
AND previous_id IS NOT DISTINCT FROM sqlc.narg(previous_id)::uuid)::boolean AS matches
FROM expense_submissions WHERE expense_id=sqlc.arg(expense_id)::uuid AND id=sqlc.arg(id)::uuid;

-- name: LatestOwnSubmission :one
SELECT id::text, (status='pending' AND base_version=sqlc.arg(version) AND items=sqlc.arg(items)::text::jsonb
AND reason=sqlc.arg(reason) AND evidence IS NOT DISTINCT FROM sqlc.narg(evidence)::bytea)::boolean AS unchanged
FROM expense_submissions WHERE expense_id=sqlc.arg(expense_id) AND participant_id=sqlc.arg(participant_id)
ORDER BY submitted_at DESC,id DESC LIMIT 1;

-- name: SupersedeOwnSubmission :exec
UPDATE expense_submissions SET status='superseded'
WHERE expense_id=$1 AND participant_id=$2 AND status='pending';

-- name: InsertExpenseSubmission :exec
INSERT INTO expense_submissions(expense_id,id,participant_id,base_version,items,reason,evidence,previous_id,status)
VALUES(sqlc.arg(expense_id),sqlc.arg(id),sqlc.arg(participant_id),sqlc.arg(version),sqlc.arg(items)::text::jsonb,
sqlc.arg(reason),sqlc.narg(evidence),sqlc.narg(previous_id),'pending');

-- name: ReviewPendingSubmission :execrows
UPDATE expense_submissions s SET status=sqlc.arg(decision), reviewed_at=clock_timestamp()
FROM expenses e JOIN trip_participants p ON p.trip_id=e.trip_id AND p.user_id=e.created_by
WHERE e.id=s.expense_id AND e.id=sqlc.arg(expense_id)::uuid AND e.created_by=sqlc.arg(actor)::uuid
AND s.id=sqlc.arg(id)::uuid AND s.status='pending' AND e.submission_version=s.base_version;
