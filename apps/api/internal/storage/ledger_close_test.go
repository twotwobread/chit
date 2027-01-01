package storage

import (
	"context"
	"errors"
	"github.com/google/uuid"
	"github.com/twotwobread/i-um/apps/api/internal/meeting"
	"github.com/twotwobread/i-um/apps/api/internal/trip"
	"os"
	"testing"
	"time"
)

func TestCreatorClosesOutingLedger(t *testing.T) {
	url := os.Getenv("DATABASE_URL")
	if url == "" {
		t.Skip("disposable postgres required")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	s, err := Open(ctx, url)
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	owner, member := uuid.NewString(), uuid.NewString()
	if _, err = s.pool.Exec(ctx, `insert into users(id,display_name) values($1,'A'),($2,'B')`, owner, member); err != nil {
		t.Fatal(err)
	}
	m, err := s.CreateMeetingWithOwner(ctx, meeting.CreateMeetingRecord{Name: "Close", Visibility: meeting.MeetingVisibilitySaved, CreatedBy: owner, OwnerDisplayName: "A"})
	if err != nil {
		t.Fatal(err)
	}
	var mid string
	if err = s.pool.QueryRow(ctx, `insert into meeting_members(meeting_id,user_id,role,display_name) values($1,$2,'member','B') returning id::text`, m.Meeting.ID, member).Scan(&mid); err != nil {
		t.Fatal(err)
	}
	e, err := s.CreateEventWithMeeting(ctx, meeting.CreateEventRecord{ExistingMeetingID: m.Meeting.ID, ParticipantMemberIDs: []string{m.OwnerMember.ID, mid}, Title: "Test", StartDate: time.Now(), EndDate: time.Now(), DefaultCurrency: "KRW", EventType: "outing", Status: "planned", CreatedBy: owner, OwnerDisplayName: "A"})
	if err != nil {
		t.Fatal(err)
	}
	eid := e.Event.ID
	var pid string
	if err = s.pool.QueryRow(ctx, `select id::text from event_participants where event_id=$1 and user_id=$2`, eid, member).Scan(&pid); err != nil {
		t.Fatal(err)
	}
	record := trip.EventExpenseRecord{EventID: eid, ExpenseDate: time.Now(), Title: stringPtr("test"), AmountMinor: 24000, Currency: stringPtr("KRW"), ExpenseKind: trip.ExpenseKindRegular, PayerParticipantID: e.OwnerParticipant.ID, SplitPolicy: trip.ExpenseSplitPolicyEqual, ParticipantIDs: []string{e.OwnerParticipant.ID, pid}, IncludeInSettlement: true, CreatedBy: owner}
	expense, err := s.CreateEventExpense(ctx, record)
	if err != nil {
		t.Fatal(err)
	}
	for _, u := range []string{owner, member, uuid.NewString()} {
		rows, err := s.UpcomingOutings(ctx, u, time.Now().AddDate(0, 0, -1))
		if err != nil || ((u == owner || u == member) && (len(rows) != 1 || rows[0].ID != eid)) || ((u != owner && u != member) && len(rows) != 0) {
			t.Fatalf("outings: %+v err=%v", rows, err)
		}
	}
	p, err := s.EventClosure(ctx, owner, eid, nil)
	if err != nil || !p.CanClose || len(p.Transfers) != 1 || p.Transfers[0].AmountMinor != 12000 {
		t.Fatalf("preview=%+v err=%v", p, err)
	}
	if _, err = s.EventClosure(ctx, member, eid, &p.Revision); !errors.Is(err, trip.ErrForbidden) {
		t.Fatalf("member close: %v", err)
	}
	if _, err = s.EventClosure(ctx, uuid.NewString(), eid, &p.Revision); !errors.Is(err, trip.ErrNotFound) {
		t.Fatalf("outsider: %v", err)
	}
	stale := "outdated"
	if _, err = s.EventClosure(ctx, owner, eid, &stale); !errors.Is(err, trip.ErrLedgerConflict) {
		t.Fatalf("stale close: %v", err)
	}
	done := make(chan error, 2)
	for range 2 {
		go func() { _, err := s.EventClosure(ctx, owner, eid, &p.Revision); done <- err }()
	}
	for range 2 {
		if err := <-done; err != nil {
			t.Fatal(err)
		}
	}
	for _, u := range []string{owner, member} {
		r, err := s.PersonalRequests(ctx, u)
		if err != nil || len(r) != 1 || r[0].Sending != (u == member) || r[0].AmountMinor != 12000 || r[0].EventTitle != "Test" || r[0].EventID != eid || r[0].TripID != "" {
			t.Fatalf("requests=%+v err=%v", r, err)
		}
	}
	t.Run("transfer confirmation", func(t *testing.T) {
		requests, err := s.PersonalRequests(ctx, member)
		if err != nil || len(requests) != 1 || requests[0].Status != "pending" {
			t.Fatalf("initial requests: %+v, %v", requests, err)
		}
		requestID := requests[0].ID
		for _, c := range []struct {
			user, action string
			want         error
		}{
			{owner, "confirmed", trip.ErrLedgerConflict},
			{member, "confirmed", trip.ErrForbidden},
			{owner, "sent", trip.ErrForbidden},
			{uuid.NewString(), "sent", trip.ErrNotFound},
		} {
			if err := s.UpdateTransfer(ctx, c.user, requestID, c.action); !errors.Is(err, c.want) {
				t.Fatalf("%s: got %v, want %v", c.action, err, c.want)
			}
		}
		sent, confirmed := make(chan error, 1), make(chan error, 1)
		go func() { sent <- s.UpdateTransfer(ctx, member, requestID, "sent") }()
		go func() { confirmed <- s.UpdateTransfer(ctx, owner, requestID, "confirmed") }()
		if err := <-sent; err != nil {
			t.Fatal(err)
		}
		if err := <-confirmed; err != nil && !errors.Is(err, trip.ErrLedgerConflict) {
			t.Fatal(err)
		}
		for range 2 {
			go func() { done <- s.UpdateTransfer(ctx, owner, requestID, "confirmed") }()
		}
		for range 2 {
			if err := <-done; err != nil {
				t.Fatal(err)
			}
		}
		if err := s.UpdateTransfer(ctx, member, requestID, "sent"); err != nil {
			t.Fatal(err)
		}
		for _, user := range []string{owner, member} {
			rows, err := s.PersonalRequests(ctx, user)
			if err != nil || len(rows) != 1 || rows[0].Status != "confirmed" || rows[0].AmountMinor != 12000 {
				t.Fatalf("final: %+v %v", rows, err)
			}
		}
	})
	if _, err = s.CreateEventExpense(ctx, record); !lockedError(err) {
		t.Fatalf("insert: %v", err)
	}
	if _, err = s.pool.Exec(ctx, `update expenses set memo='change' where id=$1`, expense.Expense.ID); !lockedError(err) {
		t.Fatalf("update: %v", err)
	}
	if _, err = s.DeleteEventExpenseByID(ctx, eid, expense.Expense.ID); !lockedError(err) {
		t.Fatalf("delete: %v", err)
	}
	if _, err = s.pool.Exec(ctx, `delete from expense_splits where expense_id=$1`, expense.Expense.ID); !lockedError(err) {
		t.Fatalf("splits: %v", err)
	}
	if _, err = s.pool.Exec(ctx, `delete from events where id=$1`, eid); err == nil {
		t.Fatal("deleted closed event")
	}
	if err := s.DeleteAccount(ctx, member, time.Now()); err != nil {
		t.Fatalf("account removal blocked: %v", err)
	}
	requests, err := s.PersonalRequests(ctx, owner)
	if err != nil || len(requests) != 1 || requests[0].Counterpart != "탈퇴한 사용자" {
		t.Fatalf("anonymization: %+v %v", requests, err)
	}
	if err := s.DeleteAccount(ctx, owner, time.Now()); err != nil {
		t.Fatalf("last account removal blocked: %v", err)
	}
}
func lockedError(err error) bool {
	var pe interface{ SQLState() string }
	return errors.As(err, &pe) && pe.SQLState() == "P0441"
}
