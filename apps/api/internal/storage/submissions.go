package storage

import (
	"context"
	"encoding/json"
	"errors"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/twotwobread/i-um/apps/api/internal/db"
	"github.com/twotwobread/i-um/apps/api/internal/trip"
)

func (s *Store) ExpenseSubmissions(ctx context.Context, a trip.SubmissionAction) (trip.SubmissionResult, error) {
	var result trip.SubmissionResult
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return result, err
	}
	defer tx.Rollback(ctx)
	q := s.queries.WithTx(tx)
	eid := mustUUID(a.ExpenseID)
	params := db.LockSubmissionExpenseParams{Actor: mustUUID(a.User), ExpenseID: eid, TripID: mustUUID(a.TripID)}
	var access db.LockSubmissionExpenseRow
	if a.Input != nil || a.Reject {
		access, err = q.LockSubmissionExpense(ctx, params)
	} else {
		// Keep membership and the expense version stable while other readers proceed.
		var shared db.ShareSubmissionExpenseRow
		shared, err = q.ShareSubmissionExpense(ctx, db.ShareSubmissionExpenseParams(params))
		access = db.LockSubmissionExpenseRow(shared)
	}
	if errors.Is(err, pgx.ErrNoRows) {
		return result, trip.ErrNotFound
	}
	if err != nil {
		return result, err
	}
	pid := mustUUID(access.ParticipantID)
	switch {
	case a.Input != nil:
		if access.IsAuthor {
			return result, trip.ErrForbidden
		}
		err = submitReply(ctx, q, eid, pid, access.SubmissionVersion, a.Input)
	case a.Reject:
		if !access.IsAuthor {
			return result, trip.ErrForbidden
		}
		if err = q.CheckRefundLedgerOpen(ctx, eid); err == nil {
			err = reviewSubmission(ctx, q, a.ExpenseID, a.User, a.ID, "rejected")
		}
	case a.ID != "":
		result.Evidence, err = q.VisibleSubmissionEvidence(ctx, db.VisibleSubmissionEvidenceParams{ExpenseID: eid, ID: mustUUID(a.ID), IsAuthor: access.IsAuthor, ParticipantID: pid})
		if errors.Is(err, pgx.ErrNoRows) {
			return result, trip.ErrNotFound
		}
	default:
		rows, err := q.ListVisibleSubmissions(ctx, db.ListVisibleSubmissionsParams{ExpenseID: eid, IsAuthor: access.IsAuthor, ParticipantID: pid})
		if err != nil {
			return result, err
		}
		result.List = trip.SubmissionList{Version: access.SubmissionVersion, Submissions: make([]trip.Submission, 0, len(rows))}
		for _, row := range rows {
			reply := trip.Submission{ID: row.ID, ParticipantID: row.ParticipantID, Version: row.BaseVersion, Reason: row.Reason, Status: row.Status, HasEvidence: row.HasEvidence}
			if err = json.Unmarshal([]byte(row.Items), &reply.Items); err != nil {
				return result, err
			}
			result.List.Submissions = append(result.List.Submissions, reply)
		}
	}
	if err != nil {
		return result, err
	}
	return result, tx.Commit(ctx)
}

func submitReply(ctx context.Context, q *db.Queries, eid, pid pgtype.UUID, version int64, in *trip.SubmissionInput) error {
	items, err := json.Marshal(in.Items)
	if err != nil {
		return err
	}
	var prev pgtype.UUID
	if in.PreviousID != nil {
		prev = mustUUID(*in.PreviousID)
	}
	id := mustUUID(in.ID)
	same, err := q.SubmissionRetryMatches(ctx, db.SubmissionRetryMatchesParams{ExpenseID: eid, ID: id, ParticipantID: pid, Version: in.Version, Items: string(items), Reason: in.Reason, Evidence: in.Evidence, PreviousID: prev})
	if err == nil {
		if same {
			return nil
		}
		return trip.ErrConflict
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return err
	}
	if version != in.Version {
		return trip.ErrConflict
	}
	if err = q.CheckRefundLedgerOpen(ctx, eid); err != nil {
		return err
	}
	latest, err := q.LatestOwnSubmission(ctx, db.LatestOwnSubmissionParams{ExpenseID: eid, ParticipantID: pid, Version: version, Items: string(items), Reason: in.Reason, Evidence: in.Evidence})
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return err
	}
	if (latest.ID != "" && (in.PreviousID == nil || *in.PreviousID != latest.ID)) || (latest.ID == "" && in.PreviousID != nil) {
		return trip.ErrConflict
	}
	if latest.Unchanged {
		return nil
	}
	if err = q.SupersedeOwnSubmission(ctx, db.SupersedeOwnSubmissionParams{ExpenseID: eid, ParticipantID: pid}); err != nil {
		return err
	}
	return q.InsertExpenseSubmission(ctx, db.InsertExpenseSubmissionParams{ExpenseID: eid, ID: id, ParticipantID: pid, Version: version, Items: string(items), Reason: in.Reason, Evidence: in.Evidence, PreviousID: prev})
}

func reviewSubmission(ctx context.Context, q *db.Queries, expense, actor, id, decision string) error {
	sid, ok := viewerUUID(id)
	if !ok {
		return trip.ErrValidation
	}
	n, err := q.ReviewPendingSubmission(ctx, db.ReviewPendingSubmissionParams{ExpenseID: mustUUID(expense), Actor: mustUUID(actor), ID: sid, Decision: decision})
	if err != nil {
		return err
	}
	if n != 1 {
		return trip.ErrConflict
	}
	return nil
}
