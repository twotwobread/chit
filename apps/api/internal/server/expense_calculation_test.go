package server

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	tripdomain "github.com/twotwobread/i-um/apps/api/internal/trip"
)

// calculationCaptureBackend records the calculation the handler forwards and
// echoes it back as the owner-visible value the storage layer would return.
type calculationCaptureBackend struct {
	*fakeAuthBackend
	quickRecord  *tripdomain.CreateQuickExpenseRecord
	tripRecord   *tripdomain.CreateTripExpenseRecord
	updateRecord *tripdomain.UpdateExpenseRecord
}

func (b *calculationCaptureBackend) CreateQuickExpense(ctx context.Context, record tripdomain.CreateQuickExpenseRecord) (tripdomain.CreateQuickExpenseResult, error) {
	b.quickRecord = &record
	result, err := b.fakeAuthBackend.CreateQuickExpense(ctx, record)
	result.Expense.Calculation = record.Calculation
	return result, err
}

func (b *calculationCaptureBackend) CreateTripExpense(ctx context.Context, record tripdomain.CreateTripExpenseRecord) (tripdomain.CreateTripExpenseResult, error) {
	b.tripRecord = &record
	result, err := b.fakeAuthBackend.CreateTripExpense(ctx, record)
	result.Expense.Calculation = record.Calculation
	return result, err
}

func (b *calculationCaptureBackend) UpdateExpense(_ context.Context, record tripdomain.UpdateExpenseRecord) (tripdomain.Expense, error) {
	b.updateRecord = &record
	return tripdomain.Expense{ID: record.ExpenseID, TripID: record.TripID, AnchorType: "trip_day", ExpenseDate: "2026-07-11", DisplayTitle: "저녁", AmountMinor: record.AmountMinor, Currency: "JPY", ExpenseCategory: "food", ExpenseKind: "regular", SplitPolicy: record.SplitPolicy, Calculation: record.Calculation, CreatedAt: time.Now()}, nil
}

func (b *calculationCaptureBackend) UpdateTripExpense(_ context.Context, record tripdomain.UpdateExpenseRecord) (tripdomain.Expense, error) {
	b.updateRecord = &record
	return tripdomain.Expense{ID: record.ExpenseID, TripID: record.TripID, AnchorType: "trip", ExpenseDate: "2026-07-11", DisplayTitle: "저녁", AmountMinor: record.AmountMinor, Currency: "JPY", ExpenseCategory: "food", ExpenseKind: "regular", SplitPolicy: record.SplitPolicy, Calculation: record.Calculation, CreatedAt: time.Now()}, nil
}

func serveCalculationRequest(t *testing.T, backend *calculationCaptureBackend, method string, path string, token string, body string) *httptest.ResponseRecorder {
	t.Helper()
	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(method, path, bytes.NewReader([]byte(body)))
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("Authorization", "Bearer "+token)
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(recorder, request)
	return recorder
}

func decodeResponseCalculation(t *testing.T, recorder *httptest.ResponseRecorder) *string {
	t.Helper()
	var body struct {
		Expense struct {
			Calculation *string `json:"calculation"`
		} `json:"expense"`
	}
	if err := json.NewDecoder(recorder.Body).Decode(&body); err != nil {
		t.Fatalf("decode response: %v", err)
	}
	return body.Expense.Calculation
}

func TestCreateQuickExpenseHandlerForwardsCalculation(t *testing.T) {
	backend := &calculationCaptureBackend{fakeAuthBackend: newFakeAuthBackend()}
	token := loginTestUser(t, backend.fakeAuthBackend)
	tripID := createTestTrip(t, backend.fakeAuthBackend, token)
	item := createTestScheduleItem(t, backend.fakeAuthBackend, token, tripID, "2026-07-11", `{"name":"도톤보리","address":"Dotonbori","placeType":"food"}`)
	payerID := backend.participants[tripID][0].ID
	calculation := `{"items":[{"name":"라멘","qty":2}]}`

	recorder := serveCalculationRequest(t, backend, http.MethodPost, "/trips/"+tripID+"/days/2026-07-11/expenses/quick", token,
		fmt.Sprintf(`{"scheduleItemId":%q,"tripPlaceId":null,"amountMinor":1000,"payerParticipantId":%q,"splitPolicy":"equal","participantIds":[%q],"calculation":%q}`, item.ID, payerID, payerID, calculation))
	if recorder.Code != http.StatusCreated {
		t.Fatalf("expected 201, got %d: %s", recorder.Code, recorder.Body.String())
	}
	if backend.quickRecord == nil || backend.quickRecord.Calculation == nil || *backend.quickRecord.Calculation != calculation {
		t.Fatalf("expected calculation forwarded, got %#v", backend.quickRecord)
	}
	if backend.quickRecord.AmountMinor != 1000 {
		t.Fatalf("calculation must not alter amount, got %d", backend.quickRecord.AmountMinor)
	}
	if got := decodeResponseCalculation(t, recorder); got == nil || *got != calculation {
		t.Fatalf("expected calculation in response, got %#v", got)
	}

	recorder = serveCalculationRequest(t, backend, http.MethodPost, "/trips/"+tripID+"/days/2026-07-11/expenses/quick", token,
		fmt.Sprintf(`{"scheduleItemId":%q,"tripPlaceId":null,"amountMinor":1000,"payerParticipantId":%q,"splitPolicy":"equal","participantIds":[%q],"calculation":%q}`, item.ID, payerID, payerID, strings.Repeat("x", tripdomain.MaxExpenseCalculationLength+1)))
	if recorder.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for oversized calculation, got %d: %s", recorder.Code, recorder.Body.String())
	}
}

func TestCreateTripExpenseHandlerForwardsCalculation(t *testing.T) {
	backend := &calculationCaptureBackend{fakeAuthBackend: newFakeAuthBackend()}
	token := loginTestUser(t, backend.fakeAuthBackend)
	tripID := createTestTrip(t, backend.fakeAuthBackend, token)
	payerID := backend.participants[tripID][0].ID

	recorder := serveCalculationRequest(t, backend, http.MethodPost, "/trips/"+tripID+"/expenses", token,
		fmt.Sprintf(`{"title":"항공권","expenseDate":"2026-06-12","tripDayId":null,"scheduleItemId":null,"tripPlaceId":null,"amountMinor":650000,"payerParticipantId":%q,"splitPolicy":"equal","participantIds":[%q],"memo":null,"calculation":"private"}`, payerID, payerID))
	if recorder.Code != http.StatusCreated {
		t.Fatalf("expected 201, got %d: %s", recorder.Code, recorder.Body.String())
	}
	if backend.tripRecord == nil || backend.tripRecord.Calculation == nil || *backend.tripRecord.Calculation != "private" {
		t.Fatalf("expected calculation forwarded, got %#v", backend.tripRecord)
	}
	if got := decodeResponseCalculation(t, recorder); got == nil || *got != "private" {
		t.Fatalf("expected calculation in response, got %#v", got)
	}
}

func TestUpdateExpenseHandlersForwardCalculationIntent(t *testing.T) {
	backend := &calculationCaptureBackend{fakeAuthBackend: newFakeAuthBackend()}
	token := loginTestUser(t, backend.fakeAuthBackend)
	tripID := createTestTrip(t, backend.fakeAuthBackend, token)
	payerID := backend.participants[tripID][0].ID
	expenseID := testUUID(9901)
	base := fmt.Sprintf(`"amountMinor":1000,"payerParticipantId":%q,"memo":null,"scheduleItemId":null,"tripPlaceId":null,"title":"저녁","splitPolicy":"equal","participantIds":[%q]`, payerID, payerID)

	tests := []struct {
		name string
		path string
		body string
		want *string
	}{
		{name: "day omitted", path: "/trips/" + tripID + "/days/2026-07-11/expenses/" + expenseID, body: "{" + base + "}", want: nil},
		{name: "day replace", path: "/trips/" + tripID + "/days/2026-07-11/expenses/" + expenseID, body: "{" + base + `,"calculation":"next"}`, want: stringPointer("next")},
		{name: "day clear", path: "/trips/" + tripID + "/days/2026-07-11/expenses/" + expenseID, body: "{" + base + `,"calculation":""}`, want: stringPointer("")},
		{name: "trip replace", path: "/trips/" + tripID + "/expenses/" + expenseID, body: "{" + base + `,"calculation":"next"}`, want: stringPointer("next")},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			backend.updateRecord = nil
			recorder := serveCalculationRequest(t, backend, http.MethodPatch, tt.path, token, tt.body)
			if recorder.Code != http.StatusOK {
				t.Fatalf("expected 200, got %d: %s", recorder.Code, recorder.Body.String())
			}
			if backend.updateRecord == nil {
				t.Fatal("expected repository update to be called")
			}
			got := backend.updateRecord.Calculation
			if (got == nil) != (tt.want == nil) || (got != nil && *got != *tt.want) {
				t.Fatalf("got %#v, want %#v", got, tt.want)
			}
		})
	}
}

func TestExpenseMappersOmitAbsentCalculation(t *testing.T) {
	expenseJSON, err := json.Marshal(expenseToOpenAPI(tripdomain.Expense{ExpenseDate: "2026-07-11"}))
	if err != nil {
		t.Fatal(err)
	}
	listJSON, err := json.Marshal(dayExpenseListItemToOpenAPI(tripdomain.DayExpenseListItem{ExpenseDate: "2026-07-11"}))
	if err != nil {
		t.Fatal(err)
	}
	for name, data := range map[string][]byte{"expense": expenseJSON, "list item": listJSON} {
		if bytes.Contains(data, []byte(`"calculation"`)) {
			t.Fatalf("%s must omit calculation when not visible: %s", name, data)
		}
	}

	value := "mine"
	listJSON, err = json.Marshal(dayExpenseListItemToOpenAPI(tripdomain.DayExpenseListItem{ExpenseDate: "2026-07-11", Calculation: &value}))
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Contains(listJSON, []byte(`"calculation":"mine"`)) {
		t.Fatalf("expected list item calculation, got %s", listJSON)
	}
}

func stringPointer(value string) *string {
	return &value
}
