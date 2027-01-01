package storage

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"image"
	"image/jpeg"
	"net/http/httptest"
	"os"
	"reflect"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/twotwobread/i-um/apps/api/internal/auth"
	"github.com/twotwobread/i-um/apps/api/internal/db"
	"github.com/twotwobread/i-um/apps/api/internal/server"
	"github.com/twotwobread/i-um/apps/api/internal/trip"
)

// Pause the dedicated reader after it has read its rows but before PostgreSQL commits.
type pauseSubmissionCommit struct {
	ready   chan struct{}
	release chan struct{}
}

func (p pauseSubmissionCommit) TraceQueryStart(ctx context.Context, _ *pgx.Conn, data pgx.TraceQueryStartData) context.Context {
	if data.SQL == "commit" {
		close(p.ready)
		select {
		case <-p.release:
		case <-ctx.Done():
		}
	}
	return ctx
}

func (pauseSubmissionCommit) TraceQueryEnd(context.Context, *pgx.Conn, pgx.TraceQueryEndData) {}

func TestPrivateExpenseSubmissionReview(t *testing.T) {
	url := os.Getenv("DATABASE_URL")
	if url == "" {
		t.Skip("disposable postgres required")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	s, err := Open(ctx, url)
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	// Trip owner C is neither the expense author A nor the submitter B.
	a, b, c := uuid.NewString(), uuid.NewString(), uuid.NewString()
	if _, err = s.pool.Exec(ctx, "INSERT INTO users(id,display_name) VALUES ($1,'A'),($2,'B'),($3,'C')", a, b, c); err != nil {
		t.Fatal(err)
	}
	day := time.Now().UTC()
	tour, err := s.CreateTripWithOwner(ctx, trip.CreateRecord{Name: "합성 여행", StartDate: day, EndDate: day, DefaultCurrency: "KRW", DefaultTravelMode: "transit", CreatedBy: c, OwnerDisplayName: "C"})
	if err != nil {
		t.Fatal(err)
	}
	tid := tour.Trip.ID
	join := func(user, name string) string {
		t.Helper()
		var id string
		if err := s.pool.QueryRow(ctx, "INSERT INTO trip_participants(trip_id,user_id,role,display_name) VALUES($1,$2,'member',$3) RETURNING id::text", tid, user, name).Scan(&id); err != nil {
			t.Fatal(err)
		}
		return id
	}
	pa, pb := join(a, "A"), join(b, "B")
	expense, err := s.CreateTripExpense(ctx, trip.CreateTripExpenseRecord{TripID: tid, ExpenseDate: day, Title: stringPtr("차"), AmountMinor: 12000, WalletSource: stringPtr("personal"), PaymentMethod: stringPtr("cash"), ExpenseKind: trip.ExpenseKindRegular, PayerParticipantID: pa, SplitPolicy: "equal", ParticipantIDs: []string{pa, pb}, IncludeInSettlement: true, CreatedBy: a})
	if err != nil {
		t.Fatal(err)
	}
	eid := expense.Expense.ID
	svc := trip.NewService(s)
	run := func(actor, id string, input *trip.SubmissionInput, reject bool) (trip.SubmissionResult, error) {
		return svc.ExpenseSubmissions(ctx, trip.SubmissionAction{TripID: tid, ExpenseID: eid, User: actor, ID: id, Input: input, Reject: reject})
	}
	list := func(u string) trip.SubmissionList {
		t.Helper()
		res, err := run(u, "", nil, false)
		if err != nil {
			t.Fatal(err)
		}
		return res.List
	}
	money := func() (trip.LedgerPreview, []trip.WalletBalance) {
		t.Helper()
		p, err := s.EventClosure(ctx, c, tour.Trip.EventContext.EventID, nil)
		if err != nil {
			t.Fatal(err)
		}
		w, err := s.WalletBalances(ctx, a, tid)
		if err != nil {
			t.Fatal(err)
		}
		return p, w
	}
	initial, wallet := money()
	if len(wallet) != 1 || wallet[0].PersonalMinor != -12000 {
		t.Fatalf("expected personal cash debit: %v", wallet)
	}
	if len(initial.Transfers) != 1 || initial.Transfers[0].AmountMinor != 6000 {
		t.Fatalf("initial transfers %v", initial.Transfers)
	}
	unchanged := func() {
		t.Helper()
		p, w := money()
		if !reflect.DeepEqual(p, initial) || !reflect.DeepEqual(wallet, w) {
			t.Fatalf("money changed before approval %v %v", p, w)
		}
	}
	var jpg bytes.Buffer
	if err := jpeg.Encode(&jpg, image.NewRGBA(image.Rect(0, 0, 2, 2)), nil); err != nil {
		t.Fatal(err)
	}
	qty := 0
	in := trip.SubmissionInput{ID: uuid.NewString(), Version: list(b).Version, Items: []trip.SubmissionItem{{Name: "차", Quantity: &qty}}, Reason: "마시지 않았어요", Evidence: jpg.Bytes()}
	send := func(in trip.SubmissionInput) error { _, err := run(b, "", &in, false); return err }
	if err := send(in); err != nil {
		t.Fatal(err)
	}
	if err := send(in); err != nil {
		t.Fatal(err)
	}
	t.Run("overlapping submission reads", func(t *testing.T) {
		pause := pauseSubmissionCommit{make(chan struct{}), make(chan struct{})}
		config := s.pool.Config()
		config.ConnConfig.Tracer = pause
		pool, err := pgxpool.NewWithConfig(ctx, config)
		if err != nil {
			t.Fatal(err)
		}
		defer pool.Close()
		reader := &Store{pool: pool, queries: db.New(pool)}
		done := make(chan error, 1)
		go func() {
			_, err := reader.ExpenseSubmissions(ctx, trip.SubmissionAction{TripID: tid, ExpenseID: eid, User: b})
			done <- err
		}()
		select {
		case <-pause.ready:
		case err := <-done:
			t.Fatalf("first read exited before commit: %v", err)
		case <-ctx.Done():
			t.Fatal(ctx.Err())
		}
		defer func() {
			close(pause.release)
			if err := <-done; err != nil {
				t.Errorf("first read commit: %v", err)
			}
		}()
		for _, id := range []string{"", in.ID} {
			readCtx, cancel := context.WithTimeout(ctx, 2*time.Second)
			r, err := svc.ExpenseSubmissions(readCtx, trip.SubmissionAction{TripID: tid, ExpenseID: eid, User: a, ID: id})
			cancel()
			if err != nil {
				t.Fatalf("second read while first commit is pending (id=%q): %v", id, err)
			}
			if id == "" {
				if r.List.Version != in.Version || len(r.List.Submissions) != 1 || r.List.Submissions[0].ID != in.ID {
					t.Fatal("unexpected concurrent list", r.List)
				}
			} else if !bytes.Equal(r.Evidence, in.Evidence) {
				t.Fatal("unexpected concurrent evidence")
			}
		}
	})
	if _, err := run(uuid.NewString(), "", nil, false); !errors.Is(err, trip.ErrNotFound) {
		t.Fatalf("nonmember list: %v", err)
	}
	if len(list(c).Submissions) != 0 || len(list(b).Submissions) != 1 {
		t.Fatal("visibility or duplicate")
	}
	for _, u := range []string{a, b} {
		r, err := run(u, in.ID, nil, false)
		if err != nil || !bytes.Equal(r.Evidence, jpg.Bytes()) {
			t.Fatalf("evidence %v", err)
		}
	}
	for _, u := range []string{c, uuid.NewString()} {
		if _, err := run(u, in.ID, nil, false); !errors.Is(err, trip.ErrNotFound) {
			t.Fatalf("private evidence %v", err)
		}
	}
	if _, err := run(c, in.ID, nil, true); !errors.Is(err, trip.ErrForbidden) {
		t.Fatal(err)
	}
	next := in
	next.ID = uuid.NewString()
	if err := send(next); !errors.Is(err, trip.ErrConflict) {
		t.Fatalf("old reply accepted %v", err)
	}
	next.PreviousID = &in.ID
	if err := send(next); err != nil || len(list(b).Submissions) != 1 {
		t.Fatalf("identical pending reply duplicated: %v", err)
	}
	next.Reason = "수량을 다시 확인했어요"
	// Two edits based on the same previous proposal must produce one successor.
	other := next
	other.ID = uuid.NewString()
	other.Reason = "한 번 더 확인했어요"
	submitted := make(chan error, 1)
	go func() { submitted <- send(other) }()
	firstErr, otherErr := send(next), <-submitted
	switch {
	case firstErr == nil && errors.Is(otherErr, trip.ErrConflict):
	case otherErr == nil && errors.Is(firstErr, trip.ErrConflict):
		next = other
	default:
		t.Fatalf("concurrent replacements: %v, %v", firstErr, otherErr)
	}
	save := func(user, reply, burden string) error {
		_, err := svc.UpdateTripExpense(ctx, user, tid, eid, trip.UpdateExpenseInput{ApproveSubmissionID: &reply, AmountMinor: 12000, Title: stringPtr("차"), PayerParticipantID: pa, SplitPolicy: "manual", ManualSplits: []trip.ManualExpenseSplitInput{{ParticipantID: burden, AmountMinor: 12000}}})
		return err
	}
	if err := save(a, in.ID, pa); !errors.Is(err, trip.ErrConflict) {
		t.Fatalf("superseded save %v", err)
	}
	if _, err := run(a, next.ID, nil, true); err != nil {
		t.Fatal(err)
	}
	unchanged()
	old := next
	old.ID = uuid.NewString()
	old.PreviousID = &next.ID
	if err := send(old); err != nil {
		t.Fatal(err)
	}
	if _, err := s.pool.Exec(ctx, "UPDATE expenses SET memo='작성자 수정' WHERE id=$1", eid); err != nil {
		t.Fatal(err)
	}
	if err := save(a, old.ID, pa); !errors.Is(err, trip.ErrConflict) {
		t.Fatalf("old expense save %v", err)
	}
	fresh := old
	fresh.ID = uuid.NewString()
	fresh.PreviousID = &old.ID
	if err := send(fresh); !errors.Is(err, trip.ErrConflict) {
		t.Fatal("old form accepted")
	}
	fresh.Version = list(b).Version
	if err := send(fresh); err != nil {
		t.Fatal(err)
	}
	if err := save(c, fresh.ID, pa); !errors.Is(err, trip.ErrForbidden) {
		t.Fatalf("trip owner approved: %v", err)
	}
	if err := save(a, fresh.ID, uuid.NewString()); err == nil {
		t.Fatal("invalid split participant committed")
	}
	if list(a).Submissions[0].Status != "pending" {
		t.Fatal("failed edit approved reply")
	}
	unchanged()
	results := make(chan error, 2)
	for range 2 {
		go func() { results <- save(a, fresh.ID, pa) }()
	}
	wins := 0
	for range 2 {
		err := <-results
		if err == nil {
			wins++
		} else if !errors.Is(err, trip.ErrConflict) {
			t.Fatal(err)
		}
	}
	if wins != 1 {
		t.Fatalf("saved %d times", wins)
	}
	p, w := money()
	if len(p.Transfers) != 0 || !reflect.DeepEqual(w, wallet) || list(b).Submissions[0].Status != "approved" {
		t.Fatalf("after approval %v %v", p, w)
	}
	t.Run("HTTP private evidence", func(t *testing.T) {
		const secret = "synthetic-session-signing-secret"
		handler := server.NewRouterWithConfig(s, server.Config{AuthTokenSecret: secret})
		base := "/trips/" + tid + "/expenses/" + eid + "/submissions"
		request := func(user, method, path string, body []byte, want int) []byte {
			t.Helper()
			req := httptest.NewRequest(method, path, bytes.NewReader(body))
			if user != "" {
				sess, err := s.CreateSession(ctx, user, uuid.NewString(), time.Now().Add(time.Hour), auth.Device{})
				if err != nil {
					t.Fatal(err)
				}
				token, _, err := auth.NewTokenManager(secret).IssueAccessToken(user, sess.ID)
				if err != nil {
					t.Fatal(err)
				}
				req.Header.Set("Authorization", "Bearer "+token)
			}
			w := httptest.NewRecorder()
			handler.ServeHTTP(w, req)
			if w.Code != want || w.Header().Get("Cache-Control") != "private, no-store" {
				t.Fatalf("%s %s: %d, expected %d", method, path, w.Code, want)
			}
			return w.Body.Bytes()
		}
		request("", "GET", base+"/"+fresh.ID, nil, 401)
		request(c, "GET", base+"/"+fresh.ID, nil, 404)
		for _, u := range []string{a, b} {
			var attachment struct{ Evidence []byte }
			if err := json.Unmarshal(request(u, "GET", base+"/"+fresh.ID, nil, 200), &attachment); err != nil || !bytes.Equal(attachment.Evidence, jpg.Bytes()) {
				t.Fatal("invalid evidence response")
			}
		}
		newest := fresh
		newest.ID = uuid.NewString()
		newest.PreviousID = &fresh.ID
		newest.Version = list(b).Version
		body, err := json.Marshal(newest)
		if err != nil {
			t.Fatal(err)
		}
		request(b, "POST", base, body, 200)
		request(c, "DELETE", base+"/"+newest.ID, nil, 403)
		request(a, "DELETE", base+"/"+newest.ID, nil, 200)
		if list(b).Submissions[0].Status != "rejected" {
			t.Fatal("missing HTTP rejection")
		}
	})
	t.Run("day expense ordinary edit and review", func(t *testing.T) {
		var dayID string
		err := s.pool.QueryRow(ctx, "INSERT INTO trip_days(trip_id,date,day_order) VALUES($1,$2,1) ON CONFLICT(trip_id,date) DO UPDATE SET date=excluded.date RETURNING id::text", tid, day).Scan(&dayID)
		if err != nil {
			t.Fatal(err)
		}
		place, err := s.CreateManualTripPlace(ctx, trip.CreateManualTripPlaceRecord{TripID: tid, Name: "합성 카페", Address: "가상 주소", PlaceType: "cafe"})
		if err != nil {
			t.Fatal(err)
		}
		ex, err := s.CreateQuickExpense(ctx, trip.CreateQuickExpenseRecord{TripPlaceID: &place.ID, TripID: tid, TripDayID: dayID, AmountMinor: 12000, ExpenseKind: trip.ExpenseKindRegular, PayerParticipantID: pa, SplitPolicy: "equal", ParticipantIDs: []string{pa, pb}, IncludeInSettlement: true, CreatedBy: a})
		if err != nil {
			t.Fatal(err)
		}
		eid = ex.Expense.ID
		proposal := in
		proposal.ID = uuid.NewString()
		proposal.Version = list(b).Version
		if err := send(proposal); err != nil {
			t.Fatal(err)
		}
		edit := trip.UpdateExpenseInput{AmountMinor: 12000, PayerParticipantID: pa, SplitPolicy: "equal", ParticipantIDs: []string{pa, pb}, ApproveSubmissionID: &proposal.ID}
		if _, err = svc.UpdateExpense(ctx, c, tid, dayID, eid, edit); !errors.Is(err, trip.ErrForbidden) {
			t.Fatalf("ordinary editor approved another author's reply: %v", err)
		}
		edit.ApproveSubmissionID = nil
		if _, err = svc.UpdateExpense(ctx, c, tid, dayID, eid, edit); err != nil {
			t.Fatalf("existing ordinary edit: %v", err)
		}
		current := list(b)
		if current.Submissions[0].Status != "pending" || current.Version == proposal.Version {
			t.Fatal("ordinary edit changed review history or failed to invalidate old revision")
		}
		edit.ApproveSubmissionID = &proposal.ID
		if _, err = svc.UpdateExpense(ctx, a, tid, dayID, eid, edit); !errors.Is(err, trip.ErrConflict) {
			t.Fatalf("approved after ordinary edit: %v", err)
		}
		updated := proposal
		updated.Version = current.Version
		updated.PreviousID = &proposal.ID
		updated.ID = uuid.NewString()
		if err := send(updated); err != nil {
			t.Fatal(err)
		}
		edit.ApproveSubmissionID = &updated.ID
		edit.SplitPolicy = "manual"
		edit.ParticipantIDs = nil
		edit.ManualSplits = []trip.ManualExpenseSplitInput{{ParticipantID: pa, AmountMinor: 12000}}
		if _, err = svc.UpdateExpense(ctx, a, tid, dayID, eid, edit); err != nil {
			t.Fatal(err)
		}
		if list(b).Submissions[0].Status != "approved" {
			t.Fatal("missing approval on day expense")
		}
	})

}
