package storage

import (
	"context"
	"errors"
	"github.com/google/uuid"
	"github.com/twotwobread/i-um/apps/api/internal/trip"
	"os"
	"testing"
	"time"
)

// A legacy trip expense has no event_id and uses trip participant IDs instead
// of event participant IDs. It still belongs to the linked event's ledger.
func TestTripLedgerCloseSerializesWithExpenseWrite(t *testing.T) {
	url := os.Getenv("DATABASE_URL")
	if url == "" {
		t.Skip("disposable postgres required")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	s, err := Open(ctx, url)
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	owner, member, tid, eid, mid := uuid.NewString(), uuid.NewString(), uuid.NewString(), uuid.NewString(), uuid.NewString()
	op, mp, xid := uuid.NewString(), uuid.NewString(), uuid.NewString()
	exec := func(sql string, args ...any) {
		t.Helper()
		if _, err := s.pool.Exec(ctx, sql, args...); err != nil {
			t.Fatal(err)
		}
	}
	exec(`insert into users(id,display_name) values($1,'A'),($2,'B')`, owner, member)
	exec(`insert into meetings(id,name,visibility,created_by) values($1,'M','saved',$2)`, mid, owner)
	exec(`insert into trips(id,name,start_date,end_date,default_currency,created_by) values($1,'T',current_date,current_date,'JPY',$2)`, tid, owner)
	exec(`insert into events(id,meeting_id,event_type,title,start_date,end_date,default_currency,trip_id,created_by) values($1,$2,'trip','T',current_date,current_date,'JPY',$3,$4)`, eid, mid, tid, owner)
	exec(`insert into trip_participants(id,trip_id,user_id,role,display_name) values($1,$2,$3,'owner','A'),($4,$2,$5,'member','B')`, op, tid, owner, mp, member)
	exec(`insert into event_participants(event_id,user_id,role,display_name) values($1,$2,'owner','A'),($1,$3,'member','B')`, eid, owner, member)
	exec(`insert into expenses(id,trip_id,anchor_type,expense_date,amount_minor,currency,payer_participant_id,payer_display_name,created_by) values($1,$2,'trip',current_date,700,'JPY',$3,'B',$4)`, xid, tid, mp, member)
	exec(`insert into expense_splits(expense_id,participant_id,participant_display_name,amount_minor,split_order) values($1,$2,'A',700,1)`, xid, op)
	deposit := trip.WalletTransaction{Kind: "deposit", WalletSource: "fund", Currency: "JPY", AmountMinor: 100, RequestID: "before-close"}
	if err := s.ApplyWalletTransaction(ctx, member, tid, deposit); err != nil {
		t.Fatal(err)
	}
	p, err := s.EventClosure(ctx, owner, eid, nil)
	if err != nil || len(p.Transfers) != 1 || p.Transfers[0].Sender != "A" || p.Transfers[0].Receiver != "B" {
		t.Fatalf("%+v %v", p, err)
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = tx.Rollback(ctx) }()
	if _, err = tx.Exec(ctx, `update expenses set amount_minor=800 where id=$1`, xid); err != nil {
		t.Fatal(err)
	}
	if _, err = tx.Exec(ctx, `update expense_splits set amount_minor=800 where expense_id=$1`, xid); err != nil {
		t.Fatal(err)
	}
	done := make(chan error, 1)
	go func() { _, err := s.EventClosure(ctx, owner, eid, &p.Revision); done <- err }()
	if err = tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	if err = <-done; !errors.Is(err, trip.ErrLedgerConflict) {
		t.Fatalf("accepted stale preview: %v", err)
	}
	p, err = s.EventClosure(ctx, owner, eid, nil)
	if err != nil || p.Transfers[0].AmountMinor != 800 {
		t.Fatalf("%+v %v", p, err)
	}
	if _, err = s.EventClosure(ctx, owner, eid, &p.Revision); err != nil {
		t.Fatal(err)
	}
	if _, err = s.pool.Exec(ctx, `insert into expenses(trip_id,anchor_type,expense_date,amount_minor,currency,payer_display_name,created_by) values($1,'trip',current_date,100,'JPY','A',$2)`, tid, owner); !lockedError(err) {
		t.Fatalf("accepted legacy expense: %v", err)
	}
	if _, err = s.DeleteTripByID(ctx, tid); !lockedError(err) {
		t.Fatalf("deleted trip: %v", err)
	}
	// After close a replay is still safe, while new wallet writes must roll back.
	if err := s.ApplyWalletTransaction(ctx, member, tid, deposit); err != nil {
		t.Fatal(err)
	}
	deposit.RequestID = "after-close"
	if err := s.ApplyWalletTransaction(ctx, member, tid, deposit); !lockedError(err) {
		t.Fatalf("closed wallet: %v", err)
	}
	balances, err := s.WalletBalances(ctx, owner, tid)
	if err != nil || len(balances) != 1 || balances[0].FundMinor != 100 {
		t.Fatalf("closed balances %+v %v", balances, err)
	}
	r, err := s.PersonalRequests(ctx, owner)
	if err != nil || len(r) != 1 || !r[0].Sending || r[0].Counterpart != "B" || r[0].Currency != "JPY" {
		t.Fatalf("incorrect request: %+v %v", r, err)
	}
}
