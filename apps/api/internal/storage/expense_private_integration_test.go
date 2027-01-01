package storage

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"testing"
	"time"

	"github.com/twotwobread/i-um/apps/api/internal/server"
	"github.com/twotwobread/i-um/apps/api/internal/trip"
)

func TestPrivateCalculationRoundTrip(t *testing.T) {
	databaseURL := os.Getenv("DATABASE_URL")
	if databaseURL == "" {
		t.Skip("DATABASE_URL is required for storage integration test")
	}

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	store, err := Open(ctx, databaseURL)
	if err != nil {
		t.Fatalf("open store: %v", err)
	}
	defer store.Close()

	ownerUserID := insertTripRepositoryTestUser(t, ctx, store, "idempotent owner")
	memberUserID := insertTripRepositoryTestUser(t, ctx, store, "idempotent member")
	tripID := insertTripRepositoryTestTrip(t, ctx, store, "idempotent quick expense trip", ownerUserID)
	ownerParticipantID := insertTripRepositoryTestParticipant(t, ctx, store, tripID, ownerUserID, trip.RoleOwner, "민수")
	memberParticipantID := insertTripRepositoryTestParticipant(t, ctx, store, tripID, memberUserID, trip.RoleMember, "지영")
	tripDayID := tripRepositoryTestDayID(t, ctx, store, tripID, "2026-07-11")
	placeID := insertTripRepositoryTestPlace(t, ctx, store, tripID, "도톤보리", "food")
	scheduleItemID := insertTripRepositoryTestScheduleItem(t, ctx, store, tripID, tripDayID, placeID, "도톤보리", "", "", "", 1, "0000000000000001024", 1, false)
	service := trip.NewService(store)
	raw := `{"version":1,"fx":{"basis":"charge","currency":"TWD","amount":"3419","won":"165583"}}`
	ids := []string{ownerParticipantID, memberParticipantID}
	input := trip.CreateQuickExpenseInput{ScheduleItemID: &scheduleItemID, AmountMinor: 165583, Currency: stringPtr("KRW"), PayerParticipantID: memberParticipantID, SplitPolicy: trip.ExpenseSplitPolicyEqual, ParticipantIDs: ids, Calculation: &raw, ClientMutationID: stringPtr("calculation-retry")}
	first, err := service.CreateQuickExpense(ctx, ownerUserID, tripID, tripDayID, input)
	if err != nil {
		t.Fatal(err)
	}
	again, err := service.CreateQuickExpense(ctx, ownerUserID, tripID, tripDayID, input)
	if err != nil || first.Expense.ID != again.Expense.ID {
		t.Fatalf("retry: %v", err)
	}
	check := func(user string, visible bool) {
		t.Helper()
		assert := func(p *string) {
			t.Helper()
			if visible && (p == nil || *p != raw) || !visible && p != nil {
				t.Fatalf("unexpected visibility, expected %t", visible)
			}
		}
		got, err := service.GetDayExpense(ctx, user, tripID, tripDayID, first.Expense.ID)
		if err != nil {
			t.Fatal(err)
		}
		if got.Expense.CanEditCalculation == nil || *got.Expense.CanEditCalculation != (user == ownerUserID) {
			t.Fatal("wrong edit permission")
		}
		assert(got.Expense.Calculation)
		list, err := service.ListDayExpenses(ctx, user, tripID, tripDayID)
		if err != nil || len(list.Expenses) != 1 {
			t.Fatalf("day list: %v", err)
		}
		assert(list.Expenses[0].Calculation)
		all, err := service.ListTripExpenses(ctx, user, tripID, "")
		if err != nil {
			t.Fatal(err)
		}
		for _, day := range all.Days {
			for _, e := range day.Expenses {
				if e.ID == first.Expense.ID {
					assert(e.Calculation)
					return
				}
			}
		}
		t.Fatal("missing from trip list")
	}
	check(ownerUserID, true)
	check(memberUserID, false)
	update := trip.UpdateExpenseInput{ScheduleItemID: &scheduleItemID, AmountMinor: input.AmountMinor, Currency: input.Currency, PayerParticipantID: memberParticipantID, SplitPolicy: input.SplitPolicy, ParticipantIDs: ids, Memo: stringPtr("changed")}
	forged := update
	forged.Calculation = &raw
	if _, err := service.UpdateExpense(ctx, memberUserID, tripID, tripDayID, first.Expense.ID, forged); !errors.Is(err, trip.ErrForbidden) {
		t.Fatalf("unexpected replacement result: %v", err)
	}
	apply := func() {
		t.Helper()
		if _, err := service.UpdateExpense(ctx, ownerUserID, tripID, tripDayID, first.Expense.ID, update); err != nil {
			t.Fatal(err)
		}
	}
	apply()
	check(ownerUserID, true)
	update.AmountMinor++
	apply()
	check(ownerUserID, false)
}

func TestPrivateCalculationHTTP(t *testing.T) {
	databaseURL := os.Getenv("DATABASE_URL")
	if databaseURL == "" {
		t.Skip("DATABASE_URL is required for storage integration test")
	}

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	store, err := Open(ctx, databaseURL)
	if err != nil {
		t.Fatalf("open store: %v", err)
	}
	defer store.Close()

	api := httptest.NewServer(server.NewRouterWithConfig(store, server.Config{AuthTokenSecret: "calculation-test-only", AllowDevOAuth: true}))
	defer api.Close()
	client := &http.Client{Timeout: 10 * time.Second}
	token := ""
	request := func(t *testing.T, method, path, contentType string, body []byte, expected int) []byte {
		t.Helper()
		req, err := http.NewRequestWithContext(ctx, method, api.URL+path, bytes.NewReader(body))
		if err != nil {
			t.Fatal("construct local request")
		}
		req.Header.Set("Content-Type", contentType)
		if token != "" {
			req.Header.Set("Authorization", "Bearer "+token)
		}
		resp, err := client.Do(req)
		if err != nil {
			t.Fatal("local HTTP transport failure")
		}
		defer resp.Body.Close()
		data, err := io.ReadAll(resp.Body)
		if err != nil || resp.StatusCode != expected {
			t.Fatalf("%s %s: status %d, expected %d (response omitted)", method, path, resp.StatusCode, expected)
		}
		return data
	}
	loginBody := fmt.Sprintf(`{"provider":"kakao","credential":{"devSubject":"calculation-http-%d","displayName":"receipt test"}}`, time.Now().UnixNano())
	var login struct {
		User struct {
			ID string `json:"id"`
		} `json:"user"`
		Tokens struct {
			AccessToken string `json:"accessToken"`
		} `json:"tokens"`
	}
	if err := json.Unmarshal(request(t, "POST", "/auth/oauth/login", "application/json", []byte(loginBody), 200), &login); err != nil || login.User.ID == "" || login.Tokens.AccessToken == "" {
		t.Fatal("invalid dev login response")
	}
	token = login.Tokens.AccessToken
	defer cleanupAuthDeletionFixture(t, store, []string{login.User.ID})
	tripID := insertAuthDeletionTrip(t, ctx, store, "private calculation HTTP", login.User.ID)
	insertAuthDeletionParticipant(t, ctx, store, tripID, login.User.ID, "owner", "tester", time.Now().UTC().Format(time.RFC3339))

	var payer string
	if err := store.pool.QueryRow(ctx, "SELECT id::text FROM trip_participants WHERE trip_id=$1", tripID).Scan(&payer); err != nil {
		t.Fatal(err)
	}
	const snapshot = `{"version":1,"fx":{"currency":"TWD","amount":"3419","won":"165583","basis":"charge"}}`
	body, err := json.Marshal(map[string]any{"title": "test", "expenseDate": "2026-07-11", "tripDayId": nil, "scheduleItemId": nil, "tripPlaceId": nil, "memo": nil, "payerParticipantId": payer, "amountMinor": 165583, "currency": "KRW", "splitPolicy": "equal", "participantIds": []string{payer}, "calculation": snapshot})
	if err != nil {
		t.Fatal(err)
	}
	path := "/trips/" + tripID + "/expenses"
	var created struct {
		Expense struct {
			ID          string
			Calculation string
		}
	}
	if err := json.Unmarshal(request(t, "POST", path, "application/json", body, 201), &created); err != nil || created.Expense.Calculation != snapshot {
		t.Fatal("create calculation")
	}
	var detail struct {
		Expense struct {
			Calculation        string
			CanEditCalculation bool
		}
	}
	if err := json.Unmarshal(request(t, "GET", path+"/"+created.Expense.ID, "application/json", nil, 200), &detail); err != nil || detail.Expense.Calculation != snapshot || !detail.Expense.CanEditCalculation {
		t.Fatal("detail calculation")
	}
	var list struct {
		TripExpenses []struct{ Calculation string }
	}
	if err := json.Unmarshal(request(t, "GET", path, "application/json", nil, 200), &list); err != nil || len(list.TripExpenses) != 1 || list.TripExpenses[0].Calculation != snapshot {
		t.Fatal("trip list calculation")
	}
}
