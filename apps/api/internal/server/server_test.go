package server

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"sort"
	"strings"
	"testing"
	"time"

	"github.com/twotwobread/i-um/apps/api/internal/auth"
	flightdomain "github.com/twotwobread/i-um/apps/api/internal/flight"
	meetingdomain "github.com/twotwobread/i-um/apps/api/internal/meeting"
	"github.com/twotwobread/i-um/apps/api/internal/notification"
	placedomain "github.com/twotwobread/i-um/apps/api/internal/place"
	routedomain "github.com/twotwobread/i-um/apps/api/internal/route"
	tripdomain "github.com/twotwobread/i-um/apps/api/internal/trip"
)

type fakeReadiness struct {
	schema string
	err    error
}

func (f fakeReadiness) CheckReady(context.Context) (string, error) {
	return f.schema, f.err
}

func TestHealth(t *testing.T) {
	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodGet, "/health", nil)

	NewRouter(nil).ServeHTTP(recorder, request)

	if recorder.Code != http.StatusOK {
		t.Fatalf("expected status %d, got %d", http.StatusOK, recorder.Code)
	}

	contentType := recorder.Header().Get("Content-Type")
	if contentType != "application/json" {
		t.Fatalf("expected content type application/json, got %q", contentType)
	}

	var body struct {
		Status string `json:"status"`
	}
	if err := json.NewDecoder(recorder.Body).Decode(&body); err != nil {
		t.Fatalf("decode response: %v", err)
	}
	if body.Status != "ok" {
		t.Fatalf("expected status ok, got %q", body.Status)
	}
}

func TestReady(t *testing.T) {
	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodGet, "/ready", nil)

	NewRouter(fakeReadiness{schema: "initialized"}).ServeHTTP(recorder, request)

	if recorder.Code != http.StatusOK {
		t.Fatalf("expected status %d, got %d", http.StatusOK, recorder.Code)
	}

	var body struct {
		Status string `json:"status"`
		Checks struct {
			Database struct {
				Status string `json:"status"`
			} `json:"database"`
			Metadata struct {
				Status string `json:"status"`
				Schema string `json:"schema"`
			} `json:"metadata"`
		} `json:"checks"`
	}
	if err := json.NewDecoder(recorder.Body).Decode(&body); err != nil {
		t.Fatalf("decode response: %v", err)
	}
	if body.Status != "ok" {
		t.Fatalf("expected status ok, got %q", body.Status)
	}
	if body.Checks.Database.Status != "ok" {
		t.Fatalf("expected database status ok, got %q", body.Checks.Database.Status)
	}
	if body.Checks.Metadata.Status != "ok" {
		t.Fatalf("expected metadata status ok, got %q", body.Checks.Metadata.Status)
	}
	if body.Checks.Metadata.Schema != "initialized" {
		t.Fatalf("expected schema initialized, got %q", body.Checks.Metadata.Schema)
	}
}

func TestLoginWithOAuthHandler(t *testing.T) {
	backend := newFakeAuthBackend()
	requestBody := []byte(`{
		"provider":"apple",
		"credential":{
			"devSubject":"apple-1",
			"email":"minsu@example.com",
			"emailVerified":true,
			"displayName":"민수"
		},
		"device":{"platform":"ios"}
	}`)
	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodPost, "/auth/oauth/login", bytes.NewReader(requestBody))
	request.Header.Set("Content-Type", "application/json")

	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(recorder, request)

	if recorder.Code != http.StatusOK {
		t.Fatalf("expected status %d, got %d with body %s", http.StatusOK, recorder.Code, recorder.Body.String())
	}

	var body struct {
		Result string `json:"result"`
		User   struct {
			DisplayName string `json:"displayName"`
		} `json:"user"`
		Tokens struct {
			AccessToken  string `json:"accessToken"`
			RefreshToken string `json:"refreshToken"`
		} `json:"tokens"`
	}
	if err := json.NewDecoder(recorder.Body).Decode(&body); err != nil {
		t.Fatalf("decode response: %v", err)
	}
	if body.Result != "login_success" {
		t.Fatalf("expected login_success, got %q", body.Result)
	}
	if body.User.DisplayName != "민수" {
		t.Fatalf("expected display name 민수, got %q", body.User.DisplayName)
	}
	if body.Tokens.AccessToken == "" || body.Tokens.RefreshToken == "" {
		t.Fatalf("expected tokens, got %#v", body.Tokens)
	}
}

func TestLoginWithOAuthRejectsDevCredentialWhenDisabled(t *testing.T) {
	backend := newFakeAuthBackend()
	requestBody := []byte(`{
		"provider":"kakao",
		"credential":{
			"devSubject":"should-fail"
		},
		"device":{"platform":"ios"}
	}`)
	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodPost, "/auth/oauth/login", bytes.NewReader(requestBody))
	request.Header.Set("Content-Type", "application/json")

	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: false}).ServeHTTP(recorder, request)

	if recorder.Code != http.StatusUnauthorized {
		t.Fatalf("expected status %d, got %d with body %s", http.StatusUnauthorized, recorder.Code, recorder.Body.String())
	}

	var body struct {
		Error struct {
			Code string `json:"code"`
		} `json:"error"`
	}
	if err := json.NewDecoder(recorder.Body).Decode(&body); err != nil {
		t.Fatalf("decode response: %v", err)
	}
	if body.Error.Code != "INVALID_PROVIDER_TOKEN" {
		t.Fatalf("expected INVALID_PROVIDER_TOKEN, got %q", body.Error.Code)
	}
}

func TestCreateAndListTripFlightsExposeOnlyMyPersonalDetail(t *testing.T) {
	backend := newFakeAuthBackend()
	owner := loginTestUserSession(t, backend, "owner-flight", "민수")
	member := loginTestUserSession(t, backend, "member-flight", "지영")
	tripID := createTestTrip(t, backend, owner.AccessToken)
	memberParticipantID := backend.addTripMember(t, tripID, member.UserID, "지영")
	ownerParticipantID := backend.participants[tripID][0].ID

	requestBody := []byte(fmt.Sprintf(`{
		"displayTitle":" KE 017 ",
		"flightNumber":" ke017 ",
		"departure":{"airportText":" ICN ","airportCode":" icn ","localDate":"2026-08-01","localTime":"14:30","timeZone":"Asia/Seoul"},
		"arrival":{"airportText":" LAX ","airportCode":" lax ","localDate":"2026-08-01","localTime":"09:50","timeZone":"America/Los_Angeles"},
		"passengerParticipantIds":[%q,%q]
	}`, ownerParticipantID, memberParticipantID))
	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodPost, "/trips/"+tripID+"/flights", bytes.NewReader(requestBody))
	request.Header.Set("Authorization", "Bearer "+owner.AccessToken)
	request.Header.Set("Content-Type", "application/json")

	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(recorder, request)

	if recorder.Code != http.StatusCreated {
		t.Fatalf("expected create flight status %d, got %d with body %s", http.StatusCreated, recorder.Code, recorder.Body.String())
	}
	var createBody struct {
		Flight struct {
			ID           string  `json:"id"`
			DisplayTitle string  `json:"displayTitle"`
			FlightNumber *string `json:"flightNumber"`
			Departure    struct {
				AirportText string  `json:"airportText"`
				AirportCode *string `json:"airportCode"`
				At          string  `json:"at"`
			} `json:"departure"`
			MyPersonalDetail *struct{} `json:"myPersonalDetail"`
		} `json:"flight"`
	}
	if err := json.NewDecoder(recorder.Body).Decode(&createBody); err != nil {
		t.Fatalf("decode create response: %v", err)
	}
	if createBody.Flight.ID == "" || createBody.Flight.DisplayTitle != "KE 017" || createBody.Flight.FlightNumber == nil || *createBody.Flight.FlightNumber != "KE017" {
		t.Fatalf("unexpected created flight: %#v", createBody.Flight)
	}
	if createBody.Flight.Departure.AirportText != "ICN" || createBody.Flight.Departure.AirportCode == nil || *createBody.Flight.Departure.AirportCode != "ICN" || createBody.Flight.Departure.At != "2026-08-01T05:30:00Z" {
		t.Fatalf("unexpected departure mapping: %#v", createBody.Flight.Departure)
	}
	if createBody.Flight.MyPersonalDetail != nil {
		t.Fatalf("expected no auto-created personal detail, got %#v", createBody.Flight.MyPersonalDetail)
	}

	listRecorder := httptest.NewRecorder()
	listRequest := httptest.NewRequest(http.MethodGet, "/trips/"+tripID+"/flights", nil)
	listRequest.Header.Set("Authorization", "Bearer "+member.AccessToken)
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(listRecorder, listRequest)
	if listRecorder.Code != http.StatusOK {
		t.Fatalf("expected list status %d, got %d with body %s", http.StatusOK, listRecorder.Code, listRecorder.Body.String())
	}
	var listBody struct {
		Flights []struct {
			ID         string `json:"id"`
			Passengers []struct {
				ParticipantID string `json:"participantId"`
			} `json:"passengers"`
			MyPersonalDetail *struct{} `json:"myPersonalDetail"`
		} `json:"flights"`
	}
	if err := json.NewDecoder(listRecorder.Body).Decode(&listBody); err != nil {
		t.Fatalf("decode list response: %v", err)
	}
	if len(listBody.Flights) != 1 || len(listBody.Flights[0].Passengers) != 2 || listBody.Flights[0].MyPersonalDetail == nil {
		t.Fatalf("unexpected list response: %#v", listBody)
	}
}

func TestUpdateTripFlightSharedDetailsAllowsAnyCurrentParticipantAndPreservesPrivacy(t *testing.T) {
	backend := newFakeAuthBackend()
	owner := loginTestUserSession(t, backend, "owner-flight-update", "민수")
	member := loginTestUserSession(t, backend, "member-flight-update", "지영")
	outsider := loginTestUserSession(t, backend, "outsider-flight-update", "하준")
	tripID := createTestTrip(t, backend, owner.AccessToken)
	backend.addTripMember(t, tripID, member.UserID, "지영")
	ownerParticipantID := backend.participants[tripID][0].ID

	createBody := []byte(fmt.Sprintf(`{
		"displayTitle":"KE 017",
		"flightNumber":"KE017",
		"departure":{"airportText":"ICN","airportCode":"ICN","localDate":"2026-08-01","localTime":"14:30","timeZone":"Asia/Seoul"},
		"arrival":{"airportText":"LAX","airportCode":"LAX","localDate":"2026-08-01","localTime":"09:50","timeZone":"America/Los_Angeles"},
		"passengerParticipantIds":[%q]
	}`, ownerParticipantID))
	createRecorder := httptest.NewRecorder()
	createRequest := httptest.NewRequest(http.MethodPost, "/trips/"+tripID+"/flights", bytes.NewReader(createBody))
	createRequest.Header.Set("Authorization", "Bearer "+owner.AccessToken)
	createRequest.Header.Set("Content-Type", "application/json")
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(createRecorder, createRequest)
	if createRecorder.Code != http.StatusCreated {
		t.Fatalf("expected create status %d, got %d with body %s", http.StatusCreated, createRecorder.Code, createRecorder.Body.String())
	}
	var created struct {
		Flight struct {
			ID string `json:"id"`
		} `json:"flight"`
	}
	if err := json.NewDecoder(createRecorder.Body).Decode(&created); err != nil {
		t.Fatalf("decode create response: %v", err)
	}

	personalBody := []byte(`{"reservationNumber":"OWNER-ABC","seat":"12A","checkInUrl":null}`)
	personalRecorder := httptest.NewRecorder()
	personalRequest := httptest.NewRequest(http.MethodPut, "/trips/"+tripID+"/flights/"+created.Flight.ID+"/my-detail", bytes.NewReader(personalBody))
	personalRequest.Header.Set("Authorization", "Bearer "+owner.AccessToken)
	personalRequest.Header.Set("Content-Type", "application/json")
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(personalRecorder, personalRequest)
	if personalRecorder.Code != http.StatusOK {
		t.Fatalf("expected personal detail status %d, got %d with body %s", http.StatusOK, personalRecorder.Code, personalRecorder.Body.String())
	}

	updateBody := []byte(`{
		"displayTitle":" KE 018 ",
		"flightNumber":" ke018 ",
		"departure":{"airportText":" 인천 ","airportCode":" icn ","localDate":"2026-08-02","localTime":"14:30","timeZone":"Asia/Seoul"},
		"arrival":{"airportText":" 로스앤젤레스 ","airportCode":" lax ","localDate":"2026-08-02","localTime":"09:50","timeZone":"America/Los_Angeles"}
	}`)
	updateRecorder := httptest.NewRecorder()
	updateRequest := httptest.NewRequest(http.MethodPut, "/trips/"+tripID+"/flights/"+created.Flight.ID, bytes.NewReader(updateBody))
	updateRequest.Header.Set("Authorization", "Bearer "+member.AccessToken)
	updateRequest.Header.Set("Content-Type", "application/json")
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(updateRecorder, updateRequest)
	if updateRecorder.Code != http.StatusOK {
		t.Fatalf("expected update status %d, got %d with body %s", http.StatusOK, updateRecorder.Code, updateRecorder.Body.String())
	}
	var updateResponse struct {
		Flight struct {
			DisplayTitle     string                                    `json:"displayTitle"`
			FlightNumber     string                                    `json:"flightNumber"`
			Departure        struct{ AirportText, AirportCode string } `json:"departure"`
			MyPersonalDetail *struct{}                                 `json:"myPersonalDetail"`
		} `json:"flight"`
	}
	if err := json.NewDecoder(updateRecorder.Body).Decode(&updateResponse); err != nil {
		t.Fatalf("decode update response: %v", err)
	}
	if updateResponse.Flight.DisplayTitle != "KE 018" || updateResponse.Flight.FlightNumber != "KE018" || updateResponse.Flight.Departure.AirportText != "인천" || updateResponse.Flight.Departure.AirportCode != "ICN" {
		t.Fatalf("unexpected update response: %#v", updateResponse.Flight)
	}
	if updateResponse.Flight.MyPersonalDetail != nil {
		t.Fatalf("expected non-passenger editor not to receive owner private detail, got %#v", updateResponse.Flight.MyPersonalDetail)
	}

	ownerViewRecorder := httptest.NewRecorder()
	ownerViewRequest := httptest.NewRequest(http.MethodGet, "/trips/"+tripID+"/flights/"+created.Flight.ID, nil)
	ownerViewRequest.Header.Set("Authorization", "Bearer "+owner.AccessToken)
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(ownerViewRecorder, ownerViewRequest)
	if ownerViewRecorder.Code != http.StatusOK {
		t.Fatalf("expected owner view status %d, got %d with body %s", http.StatusOK, ownerViewRecorder.Code, ownerViewRecorder.Body.String())
	}
	if !strings.Contains(ownerViewRecorder.Body.String(), "OWNER-ABC") || !strings.Contains(ownerViewRecorder.Body.String(), "KE 018") {
		t.Fatalf("expected owner view to include own private detail and updated shared title, got %s", ownerViewRecorder.Body.String())
	}

	outsiderRecorder := httptest.NewRecorder()
	outsiderRequest := httptest.NewRequest(http.MethodPut, "/trips/"+tripID+"/flights/"+created.Flight.ID, bytes.NewReader(updateBody))
	outsiderRequest.Header.Set("Authorization", "Bearer "+outsider.AccessToken)
	outsiderRequest.Header.Set("Content-Type", "application/json")
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(outsiderRecorder, outsiderRequest)
	if outsiderRecorder.Code != http.StatusForbidden {
		t.Fatalf("expected outsider status %d, got %d with body %s", http.StatusForbidden, outsiderRecorder.Code, outsiderRecorder.Body.String())
	}
}

func TestAddTripFlightPassengersUpdatesMembershipAndPreservesPersonalDetailPrivacy(t *testing.T) {
	backend := newFakeAuthBackend()
	owner := loginTestUserSession(t, backend, "owner-flight-add-passenger", "민수")
	lateMember := loginTestUserSession(t, backend, "late-flight-add-passenger", "지영")
	outsider := loginTestUserSession(t, backend, "outsider-flight-add-passenger", "하준")
	tripID := createTestTrip(t, backend, owner.AccessToken)
	lateParticipantID := backend.addTripMember(t, tripID, lateMember.UserID, "지영")
	ownerParticipantID := backend.participants[tripID][0].ID

	createBody := []byte(fmt.Sprintf(`{
		"displayTitle":"KE 017",
		"departure":{"airportText":"ICN","localDate":"2026-08-01","localTime":"14:30","timeZone":"Asia/Seoul"},
		"arrival":{"airportText":"LAX","localDate":"2026-08-01","localTime":"09:50","timeZone":"America/Los_Angeles"},
		"passengerParticipantIds":[%q]
	}`, ownerParticipantID))
	createRecorder := httptest.NewRecorder()
	createRequest := httptest.NewRequest(http.MethodPost, "/trips/"+tripID+"/flights", bytes.NewReader(createBody))
	createRequest.Header.Set("Authorization", "Bearer "+owner.AccessToken)
	createRequest.Header.Set("Content-Type", "application/json")
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(createRecorder, createRequest)
	if createRecorder.Code != http.StatusCreated {
		t.Fatalf("expected create status %d, got %d with body %s", http.StatusCreated, createRecorder.Code, createRecorder.Body.String())
	}
	var created struct {
		Flight struct {
			ID string `json:"id"`
		} `json:"flight"`
	}
	if err := json.NewDecoder(createRecorder.Body).Decode(&created); err != nil {
		t.Fatalf("decode create response: %v", err)
	}

	personalBody := []byte(`{"reservationNumber":"OWNER-ABC","seat":"12A","checkInUrl":null}`)
	personalRecorder := httptest.NewRecorder()
	personalRequest := httptest.NewRequest(http.MethodPut, "/trips/"+tripID+"/flights/"+created.Flight.ID+"/my-detail", bytes.NewReader(personalBody))
	personalRequest.Header.Set("Authorization", "Bearer "+owner.AccessToken)
	personalRequest.Header.Set("Content-Type", "application/json")
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(personalRecorder, personalRequest)
	if personalRecorder.Code != http.StatusOK {
		t.Fatalf("expected personal detail status %d, got %d with body %s", http.StatusOK, personalRecorder.Code, personalRecorder.Body.String())
	}

	addBody := []byte(fmt.Sprintf(`{"passengerParticipantIds":[%q]}`, lateParticipantID))
	addRecorder := httptest.NewRecorder()
	addRequest := httptest.NewRequest(http.MethodPost, "/trips/"+tripID+"/flights/"+created.Flight.ID+"/passengers", bytes.NewReader(addBody))
	addRequest.Header.Set("Authorization", "Bearer "+owner.AccessToken)
	addRequest.Header.Set("Content-Type", "application/json")
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(addRecorder, addRequest)
	if addRecorder.Code != http.StatusOK {
		t.Fatalf("expected add passengers status %d, got %d with body %s", http.StatusOK, addRecorder.Code, addRecorder.Body.String())
	}
	var addResponse struct {
		Flight struct {
			Passengers []struct {
				ParticipantID string `json:"participantId"`
			} `json:"passengers"`
		} `json:"flight"`
	}
	if err := json.NewDecoder(addRecorder.Body).Decode(&addResponse); err != nil {
		t.Fatalf("decode add response: %v", err)
	}
	if len(addResponse.Flight.Passengers) != 2 {
		t.Fatalf("expected updated passenger list, got %#v", addResponse.Flight.Passengers)
	}

	lateListRecorder := httptest.NewRecorder()
	lateListRequest := httptest.NewRequest(http.MethodGet, "/trips/"+tripID+"/flights", nil)
	lateListRequest.Header.Set("Authorization", "Bearer "+lateMember.AccessToken)
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(lateListRecorder, lateListRequest)
	if lateListRecorder.Code != http.StatusOK {
		t.Fatalf("expected late member list status %d, got %d with body %s", http.StatusOK, lateListRecorder.Code, lateListRecorder.Body.String())
	}
	var lateList struct {
		Flights []struct {
			MyPersonalDetail *struct {
				ReservationNumber *string `json:"reservationNumber"`
				Seat              *string `json:"seat"`
			} `json:"myPersonalDetail"`
		} `json:"flights"`
	}
	if err := json.NewDecoder(lateListRecorder.Body).Decode(&lateList); err != nil {
		t.Fatalf("decode late member list: %v", err)
	}
	if len(lateList.Flights) != 1 || lateList.Flights[0].MyPersonalDetail == nil {
		t.Fatalf("expected added passenger to see flight as mine, got %#v", lateList)
	}
	if lateList.Flights[0].MyPersonalDetail.ReservationNumber != nil || lateList.Flights[0].MyPersonalDetail.Seat != nil {
		t.Fatalf("expected other passenger private detail to remain hidden, got %#v", lateList.Flights[0].MyPersonalDetail)
	}

	returnCreateBody := []byte(fmt.Sprintf(`{
		"displayTitle":"KE 018",
		"departure":{"airportText":"LAX","localDate":"2026-08-05","localTime":"12:00","timeZone":"America/Los_Angeles"},
		"arrival":{"airportText":"ICN","localDate":"2026-08-06","localTime":"17:00","timeZone":"Asia/Seoul"},
		"passengerParticipantIds":[%q]
	}`, ownerParticipantID))
	returnCreateRecorder := httptest.NewRecorder()
	returnCreateRequest := httptest.NewRequest(http.MethodPost, "/trips/"+tripID+"/flights", bytes.NewReader(returnCreateBody))
	returnCreateRequest.Header.Set("Authorization", "Bearer "+owner.AccessToken)
	returnCreateRequest.Header.Set("Content-Type", "application/json")
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(returnCreateRecorder, returnCreateRequest)
	if returnCreateRecorder.Code != http.StatusCreated {
		t.Fatalf("expected return flight create status %d, got %d with body %s", http.StatusCreated, returnCreateRecorder.Code, returnCreateRecorder.Body.String())
	}
	var returnCreated struct {
		Flight struct {
			ID string `json:"id"`
		} `json:"flight"`
	}
	if err := json.NewDecoder(returnCreateRecorder.Body).Decode(&returnCreated); err != nil {
		t.Fatalf("decode return create response: %v", err)
	}
	returnAddRecorder := httptest.NewRecorder()
	returnAddRequest := httptest.NewRequest(http.MethodPost, "/trips/"+tripID+"/flights/"+returnCreated.Flight.ID+"/passengers", bytes.NewReader(addBody))
	returnAddRequest.Header.Set("Authorization", "Bearer "+owner.AccessToken)
	returnAddRequest.Header.Set("Content-Type", "application/json")
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(returnAddRecorder, returnAddRequest)
	if returnAddRecorder.Code != http.StatusOK {
		t.Fatalf("expected same passenger on another flight status %d, got %d with body %s", http.StatusOK, returnAddRecorder.Code, returnAddRecorder.Body.String())
	}

	duplicateRecorder := httptest.NewRecorder()
	duplicateRequest := httptest.NewRequest(http.MethodPost, "/trips/"+tripID+"/flights/"+created.Flight.ID+"/passengers", bytes.NewReader(addBody))
	duplicateRequest.Header.Set("Authorization", "Bearer "+owner.AccessToken)
	duplicateRequest.Header.Set("Content-Type", "application/json")
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(duplicateRecorder, duplicateRequest)
	if duplicateRecorder.Code != http.StatusConflict {
		t.Fatalf("expected duplicate status %d, got %d with body %s", http.StatusConflict, duplicateRecorder.Code, duplicateRecorder.Body.String())
	}

	outsiderRecorder := httptest.NewRecorder()
	outsiderRequest := httptest.NewRequest(http.MethodPost, "/trips/"+tripID+"/flights/"+created.Flight.ID+"/passengers", bytes.NewReader(addBody))
	outsiderRequest.Header.Set("Authorization", "Bearer "+outsider.AccessToken)
	outsiderRequest.Header.Set("Content-Type", "application/json")
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(outsiderRecorder, outsiderRequest)
	if outsiderRecorder.Code != http.StatusForbidden {
		t.Fatalf("expected outsider status %d, got %d with body %s", http.StatusForbidden, outsiderRecorder.Code, outsiderRecorder.Body.String())
	}
}

func TestFlightBoardingPassUploadOpenAndDeleteRequiresCurrentPassenger(t *testing.T) {
	backend := newFakeAuthBackend()
	objectStore := &fakeBoardingPassObjectStore{}
	owner := loginTestUserSession(t, backend, "owner-flight-attachment", "민수")
	member := loginTestUserSession(t, backend, "member-flight-attachment", "지영")
	tripID := createTestTrip(t, backend, owner.AccessToken)
	memberParticipantID := backend.addTripMember(t, tripID, member.UserID, "지영")

	createBody := []byte(fmt.Sprintf(`{
		"displayTitle":"KE 017",
		"departure":{"airportText":"ICN","localDate":"2026-08-01","localTime":"14:30","timeZone":"Asia/Seoul"},
		"arrival":{"airportText":"LAX","localDate":"2026-08-01","localTime":"09:50","timeZone":"America/Los_Angeles"},
		"passengerParticipantIds":[%q]
	}`, memberParticipantID))
	createRecorder := httptest.NewRecorder()
	createRequest := httptest.NewRequest(http.MethodPost, "/trips/"+tripID+"/flights", bytes.NewReader(createBody))
	createRequest.Header.Set("Authorization", "Bearer "+owner.AccessToken)
	createRequest.Header.Set("Content-Type", "application/json")
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true, BoardingPassObjectStore: objectStore}).ServeHTTP(createRecorder, createRequest)
	if createRecorder.Code != http.StatusCreated {
		t.Fatalf("expected create flight status %d, got %d with body %s", http.StatusCreated, createRecorder.Code, createRecorder.Body.String())
	}
	var created struct {
		Flight struct {
			ID string `json:"id"`
		} `json:"flight"`
	}
	if err := json.NewDecoder(createRecorder.Body).Decode(&created); err != nil {
		t.Fatalf("decode create flight: %v", err)
	}

	pngBytes := []byte{0x89, 'P', 'N', 'G', '\r', '\n', 0x1a, '\n', 0, 0, 0, 0, 'I', 'H', 'D', 'R'}
	nonPassengerUpload := httptest.NewRecorder()
	nonPassengerRequest := httptest.NewRequest(http.MethodPut, "/trips/"+tripID+"/flights/"+created.Flight.ID+"/my-detail/boarding-pass", bytes.NewReader(pngBytes))
	nonPassengerRequest.Header.Set("Authorization", "Bearer "+owner.AccessToken)
	nonPassengerRequest.Header.Set("Content-Type", "image/png")
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true, BoardingPassObjectStore: objectStore}).ServeHTTP(nonPassengerUpload, nonPassengerRequest)
	if nonPassengerUpload.Code != http.StatusForbidden {
		t.Fatalf("expected non-passenger upload status %d, got %d with body %s", http.StatusForbidden, nonPassengerUpload.Code, nonPassengerUpload.Body.String())
	}

	uploadRecorder := httptest.NewRecorder()
	uploadRequest := httptest.NewRequest(http.MethodPut, "/trips/"+tripID+"/flights/"+created.Flight.ID+"/my-detail/boarding-pass", bytes.NewReader(pngBytes))
	uploadRequest.Header.Set("Authorization", "Bearer "+member.AccessToken)
	uploadRequest.Header.Set("Content-Type", "image/png")
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true, BoardingPassObjectStore: objectStore}).ServeHTTP(uploadRecorder, uploadRequest)
	if uploadRecorder.Code != http.StatusOK {
		t.Fatalf("expected upload status %d, got %d with body %s", http.StatusOK, uploadRecorder.Code, uploadRecorder.Body.String())
	}
	if strings.Contains(uploadRecorder.Body.String(), "objectKey") || strings.Contains(uploadRecorder.Body.String(), "signed") {
		t.Fatalf("upload response leaked private object data: %s", uploadRecorder.Body.String())
	}

	openRecorder := httptest.NewRecorder()
	openRequest := httptest.NewRequest(http.MethodPost, "/trips/"+tripID+"/flights/"+created.Flight.ID+"/my-detail/boarding-pass/open-url", nil)
	openRequest.Header.Set("Authorization", "Bearer "+member.AccessToken)
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true, BoardingPassObjectStore: objectStore}).ServeHTTP(openRecorder, openRequest)
	if openRecorder.Code != http.StatusOK || openRecorder.Header().Get("Cache-Control") != "no-store" {
		t.Fatalf("expected open status 200/no-store, got %d cache=%q body=%s", openRecorder.Code, openRecorder.Header().Get("Cache-Control"), openRecorder.Body.String())
	}
	var opened struct {
		URL         string `json:"url"`
		ContentType string `json:"contentType"`
		ByteSize    int    `json:"byteSize"`
	}
	if err := json.NewDecoder(openRecorder.Body).Decode(&opened); err != nil {
		t.Fatalf("decode open response: %v", err)
	}
	if opened.URL == "" || opened.ContentType != "image/png" || opened.ByteSize != len(pngBytes) {
		t.Fatalf("unexpected open response: %#v", opened)
	}

	deleteRecorder := httptest.NewRecorder()
	deleteRequest := httptest.NewRequest(http.MethodDelete, "/trips/"+tripID+"/flights/"+created.Flight.ID+"/my-detail/boarding-pass", nil)
	deleteRequest.Header.Set("Authorization", "Bearer "+member.AccessToken)
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true, BoardingPassObjectStore: objectStore}).ServeHTTP(deleteRecorder, deleteRequest)
	if deleteRecorder.Code != http.StatusNoContent {
		t.Fatalf("expected delete status %d, got %d with body %s", http.StatusNoContent, deleteRecorder.Code, deleteRecorder.Body.String())
	}
}

func TestGetMeHandlerMatchesDeprecatedAuthMe(t *testing.T) {
	backend := newFakeAuthBackend()
	accessToken := loginTestUser(t, backend)

	requestCurrentProfile := func(path string) (int, string) {
		t.Helper()
		recorder := httptest.NewRecorder()
		request := httptest.NewRequest(http.MethodGet, path, nil)
		request.Header.Set("Authorization", "Bearer "+accessToken)

		NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(recorder, request)
		return recorder.Code, recorder.Body.String()
	}

	meStatus, meBody := requestCurrentProfile("/me")
	legacyStatus, legacyBody := requestCurrentProfile("/auth/me")

	if meStatus != http.StatusOK {
		t.Fatalf("expected /me status %d, got %d with body %s", http.StatusOK, meStatus, meBody)
	}
	if legacyStatus != http.StatusOK {
		t.Fatalf("expected /auth/me status %d, got %d with body %s", http.StatusOK, legacyStatus, legacyBody)
	}
	if meBody != legacyBody {
		t.Fatalf("expected /me and /auth/me response bodies to match\n/me: %s\n/auth/me: %s", meBody, legacyBody)
	}

	var body struct {
		User struct {
			ID          string  `json:"id"`
			DisplayName string  `json:"displayName"`
			Email       *string `json:"email"`
			AvatarURL   *string `json:"avatarUrl"`
		} `json:"user"`
		LinkedProviders []string `json:"linkedProviders"`
	}
	if err := json.Unmarshal([]byte(meBody), &body); err != nil {
		t.Fatalf("decode /me response: %v", err)
	}
	if body.User.ID != "user-1" || body.User.DisplayName != "민수" {
		t.Fatalf("unexpected user profile: %#v", body.User)
	}
	if body.User.Email == nil || *body.User.Email != "apple-1@example.com" {
		t.Fatalf("expected email apple-1@example.com, got %#v", body.User.Email)
	}
	if body.User.AvatarURL != nil {
		t.Fatalf("expected null avatarUrl, got %#v", body.User.AvatarURL)
	}
	if len(body.LinkedProviders) != 1 || body.LinkedProviders[0] != "apple" {
		t.Fatalf("expected linked provider apple, got %#v", body.LinkedProviders)
	}
}

func TestGetMeHandlerMatchesDeprecatedAuthMeUnauthorized(t *testing.T) {
	backend := newFakeAuthBackend()

	requestCurrentProfile := func(path string) (int, string) {
		t.Helper()
		recorder := httptest.NewRecorder()
		request := httptest.NewRequest(http.MethodGet, path, nil)

		NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(recorder, request)
		return recorder.Code, recorder.Body.String()
	}

	meStatus, meBody := requestCurrentProfile("/me")
	legacyStatus, legacyBody := requestCurrentProfile("/auth/me")

	if meStatus != http.StatusUnauthorized {
		t.Fatalf("expected /me status %d, got %d with body %s", http.StatusUnauthorized, meStatus, meBody)
	}
	if legacyStatus != http.StatusUnauthorized {
		t.Fatalf("expected /auth/me status %d, got %d with body %s", http.StatusUnauthorized, legacyStatus, legacyBody)
	}
	if meBody != legacyBody {
		t.Fatalf("expected unauthorized bodies to match\n/me: %s\n/auth/me: %s", meBody, legacyBody)
	}

	var body struct {
		Error struct {
			Code string `json:"code"`
		} `json:"error"`
	}
	if err := json.Unmarshal([]byte(meBody), &body); err != nil {
		t.Fatalf("decode /me unauthorized response: %v", err)
	}
	if body.Error.Code != "UNAUTHORIZED" {
		t.Fatalf("expected UNAUTHORIZED, got %q", body.Error.Code)
	}
}

func TestRegisterPushTokenHandlerRegistersCurrentUserToken(t *testing.T) {
	backend := newFakeAuthBackend()
	accessToken := loginTestUser(t, backend)

	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodPost, "/me/push-tokens", bytes.NewReader([]byte(`{"installationId":"installation-123","expoPushToken":"ExpoPushToken[xxxxxxxxxxxxxxxxxxxx]","platform":"ios"}`)))
	request.Header.Set("Authorization", "Bearer "+accessToken)
	request.Header.Set("Content-Type", "application/json")

	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(recorder, request)

	if recorder.Code != http.StatusOK {
		t.Fatalf("expected status %d, got %d with body %s", http.StatusOK, recorder.Code, recorder.Body.String())
	}
	var body struct {
		InstallationID string `json:"installationId"`
		Platform       string `json:"platform"`
		Status         string `json:"status"`
	}
	if err := json.NewDecoder(recorder.Body).Decode(&body); err != nil {
		t.Fatalf("decode response: %v", err)
	}
	if body.InstallationID != "installation-123" || body.Platform != "ios" || body.Status != "active" {
		t.Fatalf("unexpected push token response: %#v", body)
	}
}

func TestListAndMarkNotificationsHandler(t *testing.T) {
	backend := newFakeAuthBackend()
	session := loginTestUserSession(t, backend, "notification-user", "민수")
	readAt := time.Date(2026, 7, 19, 10, 0, 0, 0, time.UTC)
	backend.notifications[session.UserID] = []notification.UserNotification{{
		ID:         testUUID(8801),
		EventType:  notification.EventTypeExpenseCreated,
		Title:      "민수님이 지출을 등록했어요",
		Body:       "도톤보리 식사 18,500원",
		ActionPath: "/trips/trip-1/settle?expenseId=expense-1",
		Snapshot: notification.NotificationSnapshot{
			TripID:           "trip-1",
			ExpenseID:        "expense-1",
			ActorDisplayName: "민수",
			ExpenseTitle:     "도톤보리 식사",
			AmountMinor:      18500,
			Currency:         "KRW",
		},
		CreatedAt: time.Date(2026, 7, 19, 9, 0, 0, 0, time.UTC),
	}}

	listRecorder := httptest.NewRecorder()
	listRequest := httptest.NewRequest(http.MethodGet, "/me/notifications?limit=10", nil)
	listRequest.Header.Set("Authorization", "Bearer "+session.AccessToken)
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(listRecorder, listRequest)
	if listRecorder.Code != http.StatusOK {
		t.Fatalf("expected list status %d, got %d with body %s", http.StatusOK, listRecorder.Code, listRecorder.Body.String())
	}
	var listBody struct {
		Notifications []struct {
			ID       string  `json:"id"`
			ReadAt   *string `json:"readAt"`
			Snapshot struct {
				AmountMinor int64  `json:"amountMinor"`
				Currency    string `json:"currency"`
			} `json:"snapshot"`
		} `json:"notifications"`
	}
	if err := json.NewDecoder(listRecorder.Body).Decode(&listBody); err != nil {
		t.Fatalf("decode list response: %v", err)
	}
	if len(listBody.Notifications) != 1 || listBody.Notifications[0].Snapshot.AmountMinor != 18500 || listBody.Notifications[0].Snapshot.Currency != "KRW" || listBody.Notifications[0].ReadAt != nil {
		t.Fatalf("unexpected notification list: %#v", listBody.Notifications)
	}

	backend.notifications[session.UserID][0].ReadAt = &readAt
	markRecorder := httptest.NewRecorder()
	markRequest := httptest.NewRequest(http.MethodPatch, "/me/notifications/"+backend.notifications[session.UserID][0].ID+"/read", nil)
	markRequest.Header.Set("Authorization", "Bearer "+session.AccessToken)
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(markRecorder, markRequest)
	if markRecorder.Code != http.StatusOK {
		t.Fatalf("expected mark status %d, got %d with body %s", http.StatusOK, markRecorder.Code, markRecorder.Body.String())
	}
}

func TestUpdateMeHandlerUpdatesDisplayName(t *testing.T) {
	backend := newFakeAuthBackend()
	accessToken := loginTestUser(t, backend)

	patchBody := []byte(`{"displayName":"  지  영  "}`)
	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodPatch, "/me", bytes.NewReader(patchBody))
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("Authorization", "Bearer "+accessToken)

	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(recorder, request)

	if recorder.Code != http.StatusOK {
		t.Fatalf("expected update status %d, got %d with body %s", http.StatusOK, recorder.Code, recorder.Body.String())
	}

	var body struct {
		User struct {
			DisplayName string `json:"displayName"`
		} `json:"user"`
		LinkedProviders []string `json:"linkedProviders"`
	}
	if err := json.NewDecoder(recorder.Body).Decode(&body); err != nil {
		t.Fatalf("decode update response: %v", err)
	}
	if body.User.DisplayName != "지  영" {
		t.Fatalf("expected trimmed display name 지  영, got %q", body.User.DisplayName)
	}
	if len(body.LinkedProviders) != 1 || body.LinkedProviders[0] != "apple" {
		t.Fatalf("expected linked provider apple, got %#v", body.LinkedProviders)
	}

	getRecorder := httptest.NewRecorder()
	getRequest := httptest.NewRequest(http.MethodGet, "/me", nil)
	getRequest.Header.Set("Authorization", "Bearer "+accessToken)
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(getRecorder, getRequest)
	if getRecorder.Code != http.StatusOK {
		t.Fatalf("expected get /me status %d, got %d with body %s", http.StatusOK, getRecorder.Code, getRecorder.Body.String())
	}
	var meBody struct {
		User struct {
			DisplayName string `json:"displayName"`
		} `json:"user"`
	}
	if err := json.NewDecoder(getRecorder.Body).Decode(&meBody); err != nil {
		t.Fatalf("decode /me response: %v", err)
	}
	if meBody.User.DisplayName != "지  영" {
		t.Fatalf("expected /me display name 지  영, got %q", meBody.User.DisplayName)
	}
}

func TestUpdateMeHandlerAllowsSameValueNoop(t *testing.T) {
	backend := newFakeAuthBackend()
	accessToken := loginTestUser(t, backend)

	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodPatch, "/me", bytes.NewReader([]byte(`{"displayName":"  민수  "}`)))
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("Authorization", "Bearer "+accessToken)

	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(recorder, request)

	if recorder.Code != http.StatusOK {
		t.Fatalf("expected same-value status %d, got %d with body %s", http.StatusOK, recorder.Code, recorder.Body.String())
	}
	var body struct {
		User struct {
			DisplayName string `json:"displayName"`
		} `json:"user"`
	}
	if err := json.NewDecoder(recorder.Body).Decode(&body); err != nil {
		t.Fatalf("decode same-value response: %v", err)
	}
	if body.User.DisplayName != "민수" {
		t.Fatalf("expected same-value display name 민수, got %q", body.User.DisplayName)
	}
}

func TestUpdateMeHandlerRejectsInvalidDisplayName(t *testing.T) {
	backend := newFakeAuthBackend()
	accessToken := loginTestUser(t, backend)

	cases := []struct {
		name string
		body string
	}{
		{name: "empty after trim", body: `{"displayName":"   "}`},
		{name: "over 20 code points", body: fmt.Sprintf(`{"displayName":%q}`, strings.Repeat("가", 21))},
	}

	for _, tt := range cases {
		t.Run(tt.name, func(t *testing.T) {
			recorder := httptest.NewRecorder()
			request := httptest.NewRequest(http.MethodPatch, "/me", bytes.NewReader([]byte(tt.body)))
			request.Header.Set("Content-Type", "application/json")
			request.Header.Set("Authorization", "Bearer "+accessToken)

			NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(recorder, request)

			if recorder.Code != http.StatusBadRequest {
				t.Fatalf("expected validation status %d, got %d with body %s", http.StatusBadRequest, recorder.Code, recorder.Body.String())
			}
			var body struct {
				Error struct {
					Code    string `json:"code"`
					Details []struct {
						Field   string `json:"field"`
						Message string `json:"message"`
					} `json:"details"`
				} `json:"error"`
			}
			if err := json.NewDecoder(recorder.Body).Decode(&body); err != nil {
				t.Fatalf("decode validation response: %v", err)
			}
			if body.Error.Code != "VALIDATION_ERROR" {
				t.Fatalf("expected VALIDATION_ERROR, got %q", body.Error.Code)
			}
			if len(body.Error.Details) != 1 || body.Error.Details[0].Field != "displayName" || body.Error.Details[0].Message != "이름은 1~20자로 입력해주세요." {
				t.Fatalf("unexpected validation details: %#v", body.Error.Details)
			}
			if backend.users["user-1"].DisplayName != "민수" {
				t.Fatalf("expected previous display name to remain 민수, got %q", backend.users["user-1"].DisplayName)
			}
		})
	}
}

func TestUpdateMeHandlerRequiresAuth(t *testing.T) {
	backend := newFakeAuthBackend()
	_ = loginTestUser(t, backend)

	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodPatch, "/me", bytes.NewReader([]byte(`{"displayName":"지영"}`)))
	request.Header.Set("Content-Type", "application/json")

	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(recorder, request)

	if recorder.Code != http.StatusUnauthorized {
		t.Fatalf("expected unauthorized status %d, got %d with body %s", http.StatusUnauthorized, recorder.Code, recorder.Body.String())
	}
	if backend.users["user-1"].DisplayName != "민수" {
		t.Fatalf("expected display name to remain 민수, got %q", backend.users["user-1"].DisplayName)
	}
}

func TestDeleteMeHandlerDeletesAccountAndInvalidatesTokens(t *testing.T) {
	backend := newFakeAuthBackend()
	session := loginTestUserSession(t, backend, "apple-1", "민수")

	deleteRecorder := httptest.NewRecorder()
	deleteRequest := httptest.NewRequest(http.MethodDelete, "/me", nil)
	deleteRequest.Header.Set("Authorization", "Bearer "+session.AccessToken)
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(deleteRecorder, deleteRequest)

	if deleteRecorder.Code != http.StatusNoContent {
		t.Fatalf("expected delete status %d, got %d with body %s", http.StatusNoContent, deleteRecorder.Code, deleteRecorder.Body.String())
	}
	if deleteRecorder.Body.String() != "" {
		t.Fatalf("expected empty delete response body, got %q", deleteRecorder.Body.String())
	}

	deletedUser := backend.users[session.UserID]
	if deletedUser.DisplayName != "탈퇴한 사용자" || deletedUser.Email != nil || deletedUser.EmailVerified || deletedUser.AvatarURL != nil {
		t.Fatalf("expected deleted user PII wiped, got %#v", deletedUser)
	}

	meRecorder := httptest.NewRecorder()
	meRequest := httptest.NewRequest(http.MethodGet, "/me", nil)
	meRequest.Header.Set("Authorization", "Bearer "+session.AccessToken)
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(meRecorder, meRequest)
	if meRecorder.Code != http.StatusUnauthorized {
		t.Fatalf("expected old access token status %d, got %d with body %s", http.StatusUnauthorized, meRecorder.Code, meRecorder.Body.String())
	}

	refreshRecorder := httptest.NewRecorder()
	refreshRequest := httptest.NewRequest(http.MethodPost, "/auth/token/refresh", bytes.NewReader([]byte(fmt.Sprintf(`{"refreshToken":%q}`, session.RefreshToken))))
	refreshRequest.Header.Set("Content-Type", "application/json")
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(refreshRecorder, refreshRequest)
	if refreshRecorder.Code != http.StatusUnauthorized {
		t.Fatalf("expected old refresh token status %d, got %d with body %s", http.StatusUnauthorized, refreshRecorder.Code, refreshRecorder.Body.String())
	}

	relogin := loginTestUserSession(t, backend, "apple-1", "민수")
	if relogin.UserID == session.UserID {
		t.Fatalf("expected same provider relogin to create a new user id, got %q", relogin.UserID)
	}
}

func TestDeleteMeHandlerRequiresAuth(t *testing.T) {
	backend := newFakeAuthBackend()

	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodDelete, "/me", nil)
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(recorder, request)

	if recorder.Code != http.StatusUnauthorized {
		t.Fatalf("expected delete unauthorized status %d, got %d with body %s", http.StatusUnauthorized, recorder.Code, recorder.Body.String())
	}
}

func TestCreateMeetingAndOneOffEventVisibility(t *testing.T) {
	backend := newFakeAuthBackend()
	session := loginTestUserSession(t, backend, "meeting-owner", "민수")

	createMeetingRecorder := httptest.NewRecorder()
	createMeetingRequest := httptest.NewRequest(http.MethodPost, "/meetings", bytes.NewReader([]byte(`{"name":"  동네 친구들  "}`)))
	createMeetingRequest.Header.Set("Content-Type", "application/json")
	createMeetingRequest.Header.Set("Authorization", "Bearer "+session.AccessToken)
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(createMeetingRecorder, createMeetingRequest)
	if createMeetingRecorder.Code != http.StatusCreated {
		t.Fatalf("expected create meeting status %d, got %d with body %s", http.StatusCreated, createMeetingRecorder.Code, createMeetingRecorder.Body.String())
	}

	var meetingBody struct {
		Meeting struct {
			ID         string `json:"id"`
			Name       string `json:"name"`
			Visibility string `json:"visibility"`
		} `json:"meeting"`
	}
	if err := json.NewDecoder(createMeetingRecorder.Body).Decode(&meetingBody); err != nil {
		t.Fatalf("decode create meeting response: %v", err)
	}
	if meetingBody.Meeting.ID == "" || meetingBody.Meeting.Name != "동네 친구들" || meetingBody.Meeting.Visibility != "saved" {
		t.Fatalf("unexpected meeting response: %#v", meetingBody.Meeting)
	}

	createEventRecorder := httptest.NewRecorder()
	createEventRequest := httptest.NewRequest(http.MethodPost, "/events", bytes.NewReader([]byte(`{
		"title":"성수 저녁",
		"startDate":"2026-09-01",
		"endDate":"2026-09-01",
		"eventType":"outing",
		"defaultCurrency":"KRW",
		"meeting":{"mode":"one_off"}
	}`)))
	createEventRequest.Header.Set("Content-Type", "application/json")
	createEventRequest.Header.Set("Authorization", "Bearer "+session.AccessToken)
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(createEventRecorder, createEventRequest)
	if createEventRecorder.Code != http.StatusCreated {
		t.Fatalf("expected create one-off event status %d, got %d with body %s", http.StatusCreated, createEventRecorder.Code, createEventRecorder.Body.String())
	}
	var eventBody struct {
		Event struct {
			ID                string `json:"id"`
			MeetingVisibility string `json:"meetingVisibility"`
			Title             string `json:"title"`
		} `json:"event"`
	}
	if err := json.NewDecoder(createEventRecorder.Body).Decode(&eventBody); err != nil {
		t.Fatalf("decode create event response: %v", err)
	}
	if eventBody.Event.ID == "" || eventBody.Event.MeetingVisibility != "one_off" || eventBody.Event.Title != "성수 저녁" {
		t.Fatalf("unexpected one-off event response: %#v", eventBody.Event)
	}

	listRecorder := httptest.NewRecorder()
	listRequest := httptest.NewRequest(http.MethodGet, "/meetings", nil)
	listRequest.Header.Set("Authorization", "Bearer "+session.AccessToken)
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(listRecorder, listRequest)
	if listRecorder.Code != http.StatusOK {
		t.Fatalf("expected list meetings status %d, got %d with body %s", http.StatusOK, listRecorder.Code, listRecorder.Body.String())
	}
	var listBody struct {
		Meetings []struct {
			ID         string `json:"id"`
			Visibility string `json:"visibility"`
		} `json:"meetings"`
	}
	if err := json.NewDecoder(listRecorder.Body).Decode(&listBody); err != nil {
		t.Fatalf("decode list meetings response: %v", err)
	}
	if len(listBody.Meetings) != 1 || listBody.Meetings[0].ID != meetingBody.Meeting.ID || listBody.Meetings[0].Visibility != "saved" {
		t.Fatalf("expected only saved meeting in list, got %#v", listBody.Meetings)
	}
}

func TestCreateOutingEventWithMetadataAndParticipantSelection(t *testing.T) {
	backend := newFakeAuthBackend()
	owner := loginTestUserSession(t, backend, "outing-owner", "민수")
	member := loginTestUserSession(t, backend, "outing-member", "지은")

	createMeetingRecorder := httptest.NewRecorder()
	createMeetingRequest := httptest.NewRequest(http.MethodPost, "/meetings", bytes.NewReader([]byte(`{"name":"성수 모임"}`)))
	createMeetingRequest.Header.Set("Content-Type", "application/json")
	createMeetingRequest.Header.Set("Authorization", "Bearer "+owner.AccessToken)
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(createMeetingRecorder, createMeetingRequest)
	if createMeetingRecorder.Code != http.StatusCreated {
		t.Fatalf("expected create meeting status %d, got %d with body %s", http.StatusCreated, createMeetingRecorder.Code, createMeetingRecorder.Body.String())
	}
	var meetingBody struct {
		Meeting struct {
			ID string `json:"id"`
		} `json:"meeting"`
		OwnerMember struct {
			ID string `json:"id"`
		} `json:"ownerMember"`
	}
	if err := json.NewDecoder(createMeetingRecorder.Body).Decode(&meetingBody); err != nil {
		t.Fatalf("decode create meeting response: %v", err)
	}

	backend.nextMeetingMember++
	memberID := testUUID(12000 + backend.nextMeetingMember)
	backend.meetingMembers[meetingBody.Meeting.ID] = append(backend.meetingMembers[meetingBody.Meeting.ID], meetingdomain.MeetingMember{
		ID:          memberID,
		MeetingID:   meetingBody.Meeting.ID,
		UserID:      member.UserID,
		Role:        meetingdomain.RoleMember,
		DisplayName: "지은",
		JoinedAt:    time.Date(2026, 8, 22, 10, 30, 0, 0, time.UTC),
	})

	createEventRecorder := httptest.NewRecorder()
	createEventRequest := httptest.NewRequest(http.MethodPost, "/events", bytes.NewReader([]byte(fmt.Sprintf(`{
		"title":" 성수 저녁 ",
		"startDate":"2026-09-01",
		"endDate":"2026-09-01",
		"startTime":"19:30",
		"placeName":" 성수 식당 ",
		"placeAddress":" 서울 성동구 ",
		"category":"meal",
		"eventType":"outing",
		"defaultCurrency":"KRW",
		"meeting":{"mode":"existing","meetingId":%q},
		"participantMemberIds":[%q]
	}`, meetingBody.Meeting.ID, meetingBody.OwnerMember.ID))))
	createEventRequest.Header.Set("Content-Type", "application/json")
	createEventRequest.Header.Set("Authorization", "Bearer "+owner.AccessToken)
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(createEventRecorder, createEventRequest)
	if createEventRecorder.Code != http.StatusCreated {
		t.Fatalf("expected create outing event status %d, got %d with body %s", http.StatusCreated, createEventRecorder.Code, createEventRecorder.Body.String())
	}
	var eventBody struct {
		Event struct {
			ID           string  `json:"id"`
			EventType    string  `json:"eventType"`
			StartTime    *string `json:"startTime"`
			PlaceName    *string `json:"placeName"`
			PlaceAddress *string `json:"placeAddress"`
			Category     *string `json:"category"`
		} `json:"event"`
	}
	if err := json.NewDecoder(createEventRecorder.Body).Decode(&eventBody); err != nil {
		t.Fatalf("decode create event response: %v", err)
	}
	if eventBody.Event.EventType != "outing" || eventBody.Event.StartTime == nil || *eventBody.Event.StartTime != "19:30" || eventBody.Event.Category == nil || *eventBody.Event.Category != "meal" {
		t.Fatalf("unexpected outing event response: %#v", eventBody.Event)
	}
	if eventBody.Event.PlaceName == nil || *eventBody.Event.PlaceName != "성수 식당" || eventBody.Event.PlaceAddress == nil || *eventBody.Event.PlaceAddress != "서울 성동구" {
		t.Fatalf("expected trimmed place metadata, got %#v", eventBody.Event)
	}

	ownerGetRecorder := httptest.NewRecorder()
	ownerGetRequest := httptest.NewRequest(http.MethodGet, "/events/"+eventBody.Event.ID, nil)
	ownerGetRequest.Header.Set("Authorization", "Bearer "+owner.AccessToken)
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(ownerGetRecorder, ownerGetRequest)
	if ownerGetRecorder.Code != http.StatusOK {
		t.Fatalf("expected get event status %d, got %d with body %s", http.StatusOK, ownerGetRecorder.Code, ownerGetRecorder.Body.String())
	}
	var detailBody struct {
		Participants []struct {
			UserID      string `json:"userId"`
			DisplayName string `json:"displayName"`
		} `json:"participants"`
	}
	if err := json.NewDecoder(ownerGetRecorder.Body).Decode(&detailBody); err != nil {
		t.Fatalf("decode event detail response: %v", err)
	}
	if len(detailBody.Participants) != 1 || detailBody.Participants[0].UserID != owner.UserID || detailBody.Participants[0].DisplayName != "민수" {
		t.Fatalf("expected selected owner-only participants, got %#v", detailBody.Participants)
	}
}

func TestCreateEventWithExistingMeetingRequiresMembershipAndGetEventRequiresParticipant(t *testing.T) {
	backend := newFakeAuthBackend()
	owner := loginTestUserSession(t, backend, "event-owner", "민수")
	outsider := loginTestUserSession(t, backend, "event-outsider", "지영")

	createMeetingRecorder := httptest.NewRecorder()
	createMeetingRequest := httptest.NewRequest(http.MethodPost, "/meetings", bytes.NewReader([]byte(`{"name":"일본 여행 멤버"}`)))
	createMeetingRequest.Header.Set("Content-Type", "application/json")
	createMeetingRequest.Header.Set("Authorization", "Bearer "+owner.AccessToken)
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(createMeetingRecorder, createMeetingRequest)
	if createMeetingRecorder.Code != http.StatusCreated {
		t.Fatalf("expected create meeting status %d, got %d with body %s", http.StatusCreated, createMeetingRecorder.Code, createMeetingRecorder.Body.String())
	}
	var meetingBody struct {
		Meeting struct {
			ID string `json:"id"`
		} `json:"meeting"`
	}
	if err := json.NewDecoder(createMeetingRecorder.Body).Decode(&meetingBody); err != nil {
		t.Fatalf("decode create meeting response: %v", err)
	}

	outsiderRecorder := httptest.NewRecorder()
	outsiderRequest := httptest.NewRequest(http.MethodPost, "/events", bytes.NewReader([]byte(fmt.Sprintf(`{
		"title":"오사카 여행",
		"startDate":"2026-09-01",
		"endDate":"2026-09-03",
		"eventType":"trip",
		"defaultCurrency":"JPY",
		"meeting":{"mode":"existing","meetingId":%q}
	}`, meetingBody.Meeting.ID))))
	outsiderRequest.Header.Set("Content-Type", "application/json")
	outsiderRequest.Header.Set("Authorization", "Bearer "+outsider.AccessToken)
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(outsiderRecorder, outsiderRequest)
	if outsiderRecorder.Code != http.StatusForbidden {
		t.Fatalf("expected outsider create event status %d, got %d with body %s", http.StatusForbidden, outsiderRecorder.Code, outsiderRecorder.Body.String())
	}

	createEventRecorder := httptest.NewRecorder()
	createEventRequest := httptest.NewRequest(http.MethodPost, "/events", bytes.NewReader([]byte(fmt.Sprintf(`{
		"title":"오사카 여행",
		"startDate":"2026-09-01",
		"endDate":"2026-09-03",
		"eventType":"trip",
		"defaultCurrency":"JPY",
		"meeting":{"mode":"existing","meetingId":%q}
	}`, meetingBody.Meeting.ID))))
	createEventRequest.Header.Set("Content-Type", "application/json")
	createEventRequest.Header.Set("Authorization", "Bearer "+owner.AccessToken)
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(createEventRecorder, createEventRequest)
	if createEventRecorder.Code != http.StatusCreated {
		t.Fatalf("expected create event status %d, got %d with body %s", http.StatusCreated, createEventRecorder.Code, createEventRecorder.Body.String())
	}
	var eventBody struct {
		Event struct {
			ID string `json:"id"`
		} `json:"event"`
	}
	if err := json.NewDecoder(createEventRecorder.Body).Decode(&eventBody); err != nil {
		t.Fatalf("decode create event response: %v", err)
	}

	outsiderGetRecorder := httptest.NewRecorder()
	outsiderGetRequest := httptest.NewRequest(http.MethodGet, "/events/"+eventBody.Event.ID, nil)
	outsiderGetRequest.Header.Set("Authorization", "Bearer "+outsider.AccessToken)
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(outsiderGetRecorder, outsiderGetRequest)
	if outsiderGetRecorder.Code != http.StatusNotFound {
		t.Fatalf("expected outsider get event status %d, got %d with body %s", http.StatusNotFound, outsiderGetRecorder.Code, outsiderGetRecorder.Body.String())
	}

	ownerGetRecorder := httptest.NewRecorder()
	ownerGetRequest := httptest.NewRequest(http.MethodGet, "/events/"+eventBody.Event.ID, nil)
	ownerGetRequest.Header.Set("Authorization", "Bearer "+owner.AccessToken)
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(ownerGetRecorder, ownerGetRequest)
	if ownerGetRecorder.Code != http.StatusOK {
		t.Fatalf("expected owner get event status %d, got %d with body %s", http.StatusOK, ownerGetRecorder.Code, ownerGetRecorder.Body.String())
	}
	var detailBody struct {
		Event struct {
			ID                string `json:"id"`
			MeetingVisibility string `json:"meetingVisibility"`
		} `json:"event"`
	}
	if err := json.NewDecoder(ownerGetRecorder.Body).Decode(&detailBody); err != nil {
		t.Fatalf("decode event detail response: %v", err)
	}
	if detailBody.Event.ID != eventBody.Event.ID || detailBody.Event.MeetingVisibility != "saved" {
		t.Fatalf("unexpected event detail: %#v", detailBody.Event)
	}

	meetingDetailRecorder := httptest.NewRecorder()
	meetingDetailRequest := httptest.NewRequest(http.MethodGet, "/meetings/"+meetingBody.Meeting.ID, nil)
	meetingDetailRequest.Header.Set("Authorization", "Bearer "+owner.AccessToken)
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(meetingDetailRecorder, meetingDetailRequest)
	if meetingDetailRecorder.Code != http.StatusOK {
		t.Fatalf("expected owner get meeting detail status %d, got %d with body %s", http.StatusOK, meetingDetailRecorder.Code, meetingDetailRecorder.Body.String())
	}
	var meetingDetailBody struct {
		Meeting struct {
			ID string `json:"id"`
		} `json:"meeting"`
		Members []struct {
			DisplayName string `json:"displayName"`
			Role        string `json:"role"`
		} `json:"members"`
		Events []struct {
			ID        string  `json:"id"`
			Title     string  `json:"title"`
			TripID    *string `json:"tripId"`
			EventType string  `json:"eventType"`
		} `json:"events"`
	}
	if err := json.NewDecoder(meetingDetailRecorder.Body).Decode(&meetingDetailBody); err != nil {
		t.Fatalf("decode meeting detail response: %v", err)
	}
	if meetingDetailBody.Meeting.ID != meetingBody.Meeting.ID || len(meetingDetailBody.Members) != 1 || meetingDetailBody.Members[0].Role != "owner" || len(meetingDetailBody.Events) != 1 || meetingDetailBody.Events[0].ID != eventBody.Event.ID {
		t.Fatalf("unexpected meeting detail body: %#v", meetingDetailBody)
	}

	outsiderMeetingRecorder := httptest.NewRecorder()
	outsiderMeetingRequest := httptest.NewRequest(http.MethodGet, "/meetings/"+meetingBody.Meeting.ID, nil)
	outsiderMeetingRequest.Header.Set("Authorization", "Bearer "+outsider.AccessToken)
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(outsiderMeetingRecorder, outsiderMeetingRequest)
	if outsiderMeetingRecorder.Code != http.StatusNotFound {
		t.Fatalf("expected outsider meeting detail status %d, got %d with body %s", http.StatusNotFound, outsiderMeetingRecorder.Code, outsiderMeetingRecorder.Body.String())
	}
}

func TestEventExpenseHandlersAndSettlement(t *testing.T) {
	backend := newFakeAuthBackend()
	session := loginTestUserSession(t, backend, "event-ledger-owner", "민수")

	createEventRecorder := httptest.NewRecorder()
	createEventRequest := httptest.NewRequest(http.MethodPost, "/events", bytes.NewReader([]byte(`{
		"title":"성수 저녁",
		"startDate":"2026-09-01",
		"endDate":"2026-09-01",
		"eventType":"outing",
		"defaultCurrency":"VND",
		"meeting":{"mode":"one_off"}
	}`)))
	createEventRequest.Header.Set("Content-Type", "application/json")
	createEventRequest.Header.Set("Authorization", "Bearer "+session.AccessToken)
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(createEventRecorder, createEventRequest)
	if createEventRecorder.Code != http.StatusCreated {
		t.Fatalf("expected create event status %d, got %d with body %s", http.StatusCreated, createEventRecorder.Code, createEventRecorder.Body.String())
	}
	var eventBody struct {
		Event struct {
			ID string `json:"id"`
		} `json:"event"`
		OwnerParticipant struct {
			ID string `json:"id"`
		} `json:"ownerParticipant"`
	}
	if err := json.NewDecoder(createEventRecorder.Body).Decode(&eventBody); err != nil {
		t.Fatalf("decode create event response: %v", err)
	}

	createExpenseRecorder := httptest.NewRecorder()
	createExpenseRequest := httptest.NewRequest(http.MethodPost, "/events/"+eventBody.Event.ID+"/expenses", bytes.NewReader([]byte(fmt.Sprintf(`{
		"title":"저녁 식사",
		"expenseDate":"2026-09-01",
		"amountMinor":42000,
		"currency":"THB",
		"expenseCategory":"food",
		"payerParticipantId":%q,
		"splitPolicy":"equal",
		"participantIds":[%q],
		"memo":"성수",
		"includeInSettlement":true
	}`, eventBody.OwnerParticipant.ID, eventBody.OwnerParticipant.ID))))
	createExpenseRequest.Header.Set("Content-Type", "application/json")
	createExpenseRequest.Header.Set("Authorization", "Bearer "+session.AccessToken)
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(createExpenseRecorder, createExpenseRequest)
	if createExpenseRecorder.Code != http.StatusCreated {
		t.Fatalf("expected create event expense status %d, got %d with body %s", http.StatusCreated, createExpenseRecorder.Code, createExpenseRecorder.Body.String())
	}
	var expenseBody struct {
		Expense struct {
			ID           string `json:"id"`
			EventID      string `json:"eventId"`
			DisplayTitle string `json:"displayTitle"`
			AmountMinor  int64  `json:"amountMinor"`
		} `json:"expense"`
	}
	if err := json.NewDecoder(createExpenseRecorder.Body).Decode(&expenseBody); err != nil {
		t.Fatalf("decode create expense response: %v", err)
	}
	if expenseBody.Expense.EventID != eventBody.Event.ID || expenseBody.Expense.DisplayTitle != "저녁 식사" || expenseBody.Expense.AmountMinor != 42000 {
		t.Fatalf("unexpected event expense body: %#v", expenseBody.Expense)
	}

	listRecorder := httptest.NewRecorder()
	listRequest := httptest.NewRequest(http.MethodGet, "/events/"+eventBody.Event.ID+"/expenses", nil)
	listRequest.Header.Set("Authorization", "Bearer "+session.AccessToken)
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(listRecorder, listRequest)
	if listRecorder.Code != http.StatusOK {
		t.Fatalf("expected list event expenses status %d, got %d with body %s", http.StatusOK, listRecorder.Code, listRecorder.Body.String())
	}
	var listBody struct {
		Expenses []struct {
			ID      string `json:"id"`
			EventID string `json:"eventId"`
		} `json:"expenses"`
	}
	if err := json.NewDecoder(listRecorder.Body).Decode(&listBody); err != nil {
		t.Fatalf("decode list event expenses response: %v", err)
	}
	if len(listBody.Expenses) != 1 || listBody.Expenses[0].ID != expenseBody.Expense.ID || listBody.Expenses[0].EventID != eventBody.Event.ID {
		t.Fatalf("unexpected event expense list: %#v", listBody.Expenses)
	}

	settlementRecorder := httptest.NewRecorder()
	settlementRequest := httptest.NewRequest(http.MethodGet, "/events/"+eventBody.Event.ID+"/settlement", nil)
	settlementRequest.Header.Set("Authorization", "Bearer "+session.AccessToken)
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(settlementRecorder, settlementRequest)
	if settlementRecorder.Code != http.StatusOK {
		t.Fatalf("expected event settlement status %d, got %d with body %s", http.StatusOK, settlementRecorder.Code, settlementRecorder.Body.String())
	}
	var settlementBody struct {
		EventID           string `json:"eventId"`
		DefaultCurrency   string `json:"defaultCurrency"`
		CurrencySummaries []struct {
			Currency       string `json:"currency"`
			TotalPaidMinor int64  `json:"totalPaidMinor"`
		} `json:"currencySummaries"`
	}
	if err := json.NewDecoder(settlementRecorder.Body).Decode(&settlementBody); err != nil {
		t.Fatalf("decode event settlement response: %v", err)
	}
	if settlementBody.EventID != eventBody.Event.ID || settlementBody.DefaultCurrency != "VND" || len(settlementBody.CurrencySummaries) != 1 || settlementBody.CurrencySummaries[0].Currency != "THB" || settlementBody.CurrencySummaries[0].TotalPaidMinor != 42000 {
		t.Fatalf("unexpected event settlement body: %#v", settlementBody)
	}

	updateRecorder := httptest.NewRecorder()
	updateRequest := httptest.NewRequest(http.MethodPut, "/events/"+eventBody.Event.ID+"/expenses/"+expenseBody.Expense.ID, bytes.NewReader([]byte(fmt.Sprintf(`{
		"title":"카페",
		"expenseDate":"2026-09-01",
		"amountMinor":18000,
		"currency":"THB",
		"payerParticipantId":%q,
		"splitPolicy":"equal",
		"participantIds":[%q]
	}`, eventBody.OwnerParticipant.ID, eventBody.OwnerParticipant.ID))))
	updateRequest.Header.Set("Content-Type", "application/json")
	updateRequest.Header.Set("Authorization", "Bearer "+session.AccessToken)
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(updateRecorder, updateRequest)
	if updateRecorder.Code != http.StatusOK {
		t.Fatalf("expected update event expense status %d, got %d with body %s", http.StatusOK, updateRecorder.Code, updateRecorder.Body.String())
	}

	deleteRecorder := httptest.NewRecorder()
	deleteRequest := httptest.NewRequest(http.MethodDelete, "/events/"+eventBody.Event.ID+"/expenses/"+expenseBody.Expense.ID, nil)
	deleteRequest.Header.Set("Authorization", "Bearer "+session.AccessToken)
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(deleteRecorder, deleteRequest)
	if deleteRecorder.Code != http.StatusNoContent {
		t.Fatalf("expected delete event expense status %d, got %d with body %s", http.StatusNoContent, deleteRecorder.Code, deleteRecorder.Body.String())
	}
}

func TestMeetingInviteLifecycleAndMemberManagementHandlers(t *testing.T) {
	backend := newFakeAuthBackend()
	owner := loginTestUserSession(t, backend, "meeting-invite-owner", "민수")
	member := loginTestUserSession(t, backend, "meeting-invite-member", "지은")
	outsider := loginTestUserSession(t, backend, "meeting-invite-outsider", "하준")

	createMeetingRecorder := httptest.NewRecorder()
	createMeetingRequest := httptest.NewRequest(http.MethodPost, "/meetings", bytes.NewReader([]byte(`{"name":"등산 모임"}`)))
	createMeetingRequest.Header.Set("Content-Type", "application/json")
	createMeetingRequest.Header.Set("Authorization", "Bearer "+owner.AccessToken)
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(createMeetingRecorder, createMeetingRequest)
	if createMeetingRecorder.Code != http.StatusCreated {
		t.Fatalf("expected create meeting status %d, got %d with body %s", http.StatusCreated, createMeetingRecorder.Code, createMeetingRecorder.Body.String())
	}
	var meetingBody struct {
		Meeting struct {
			ID string `json:"id"`
		} `json:"meeting"`
	}
	if err := json.NewDecoder(createMeetingRecorder.Body).Decode(&meetingBody); err != nil {
		t.Fatalf("decode meeting: %v", err)
	}

	memberInviteRecorder := httptest.NewRecorder()
	memberInviteRequest := httptest.NewRequest(http.MethodPost, "/meetings/"+meetingBody.Meeting.ID+"/invites", nil)
	memberInviteRequest.Header.Set("Authorization", "Bearer "+member.AccessToken)
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(memberInviteRecorder, memberInviteRequest)
	if memberInviteRecorder.Code != http.StatusNotFound {
		t.Fatalf("expected non-member invite status %d, got %d with body %s", http.StatusNotFound, memberInviteRecorder.Code, memberInviteRecorder.Body.String())
	}

	inviteRecorder := httptest.NewRecorder()
	inviteRequest := httptest.NewRequest(http.MethodPost, "/meetings/"+meetingBody.Meeting.ID+"/invites", nil)
	inviteRequest.Header.Set("Authorization", "Bearer "+owner.AccessToken)
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(inviteRecorder, inviteRequest)
	if inviteRecorder.Code != http.StatusCreated {
		t.Fatalf("expected invite status %d, got %d with body %s", http.StatusCreated, inviteRecorder.Code, inviteRecorder.Body.String())
	}
	var inviteBody struct {
		Created bool `json:"created"`
		Invite  struct {
			MeetingID string `json:"meetingId"`
			Token     string `json:"token"`
			InviteURL string `json:"inviteUrl"`
		} `json:"invite"`
	}
	if err := json.NewDecoder(inviteRecorder.Body).Decode(&inviteBody); err != nil {
		t.Fatalf("decode invite response: %v", err)
	}
	if !inviteBody.Created || inviteBody.Invite.MeetingID != meetingBody.Meeting.ID || !strings.Contains(inviteBody.Invite.InviteURL, "/invite/"+inviteBody.Invite.Token) {
		t.Fatalf("unexpected invite response: %#v", inviteBody)
	}

	acceptRecorder := httptest.NewRecorder()
	acceptRequest := httptest.NewRequest(http.MethodPost, "/invites/"+inviteBody.Invite.Token+"/accept", nil)
	acceptRequest.Header.Set("Authorization", "Bearer "+member.AccessToken)
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(acceptRecorder, acceptRequest)
	if acceptRecorder.Code != http.StatusOK {
		t.Fatalf("expected accept status %d, got %d with body %s", http.StatusOK, acceptRecorder.Code, acceptRecorder.Body.String())
	}
	var acceptBody struct {
		Scope           string `json:"scope"`
		MeetingID       string `json:"meetingId"`
		MeetingName     string `json:"meetingName"`
		Role            string `json:"role"`
		AlreadyAccepted bool   `json:"alreadyAccepted"`
	}
	if err := json.NewDecoder(acceptRecorder.Body).Decode(&acceptBody); err != nil {
		t.Fatalf("decode accept response: %v", err)
	}
	if acceptBody.Scope != "meeting" || acceptBody.MeetingID != meetingBody.Meeting.ID || acceptBody.Role != "member" || acceptBody.AlreadyAccepted {
		t.Fatalf("unexpected accept response: %#v", acceptBody)
	}

	reacceptRecorder := httptest.NewRecorder()
	reacceptRequest := httptest.NewRequest(http.MethodPost, "/invites/"+inviteBody.Invite.Token+"/accept", nil)
	reacceptRequest.Header.Set("Authorization", "Bearer "+member.AccessToken)
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(reacceptRecorder, reacceptRequest)
	if reacceptRecorder.Code != http.StatusOK {
		t.Fatalf("expected reaccept status %d, got %d with body %s", http.StatusOK, reacceptRecorder.Code, reacceptRecorder.Body.String())
	}
	var reacceptBody struct {
		AlreadyAccepted bool `json:"alreadyAccepted"`
	}
	if err := json.NewDecoder(reacceptRecorder.Body).Decode(&reacceptBody); err != nil {
		t.Fatalf("decode reaccept response: %v", err)
	}
	if !reacceptBody.AlreadyAccepted {
		t.Fatalf("expected idempotent reaccept, got %#v", reacceptBody)
	}

	meetingDetailRecorder := httptest.NewRecorder()
	meetingDetailRequest := httptest.NewRequest(http.MethodGet, "/meetings/"+meetingBody.Meeting.ID, nil)
	meetingDetailRequest.Header.Set("Authorization", "Bearer "+owner.AccessToken)
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(meetingDetailRecorder, meetingDetailRequest)
	if meetingDetailRecorder.Code != http.StatusOK {
		t.Fatalf("expected detail status %d, got %d with body %s", http.StatusOK, meetingDetailRecorder.Code, meetingDetailRecorder.Body.String())
	}
	var detailBody struct {
		Members []struct {
			ID     string `json:"id"`
			UserID string `json:"userId"`
			Role   string `json:"role"`
		} `json:"members"`
	}
	if err := json.NewDecoder(meetingDetailRecorder.Body).Decode(&detailBody); err != nil {
		t.Fatalf("decode detail response: %v", err)
	}
	var memberID string
	for _, item := range detailBody.Members {
		if item.UserID == member.UserID {
			memberID = item.ID
		}
	}
	if memberID == "" {
		t.Fatalf("expected accepted member in detail: %#v", detailBody.Members)
	}

	outsiderRemoveRecorder := httptest.NewRecorder()
	outsiderRemoveRequest := httptest.NewRequest(http.MethodDelete, "/meetings/"+meetingBody.Meeting.ID+"/members/"+memberID, nil)
	outsiderRemoveRequest.Header.Set("Authorization", "Bearer "+outsider.AccessToken)
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(outsiderRemoveRecorder, outsiderRemoveRequest)
	if outsiderRemoveRecorder.Code != http.StatusNotFound {
		t.Fatalf("expected outsider remove status %d, got %d with body %s", http.StatusNotFound, outsiderRemoveRecorder.Code, outsiderRemoveRecorder.Body.String())
	}

	removeRecorder := httptest.NewRecorder()
	removeRequest := httptest.NewRequest(http.MethodDelete, "/meetings/"+meetingBody.Meeting.ID+"/members/"+memberID, nil)
	removeRequest.Header.Set("Authorization", "Bearer "+owner.AccessToken)
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(removeRecorder, removeRequest)
	if removeRecorder.Code != http.StatusNoContent {
		t.Fatalf("expected owner remove status %d, got %d with body %s", http.StatusNoContent, removeRecorder.Code, removeRecorder.Body.String())
	}

	reacceptForLeaveRecorder := httptest.NewRecorder()
	reacceptForLeaveRequest := httptest.NewRequest(http.MethodPost, "/invites/"+inviteBody.Invite.Token+"/accept", nil)
	reacceptForLeaveRequest.Header.Set("Authorization", "Bearer "+member.AccessToken)
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(reacceptForLeaveRecorder, reacceptForLeaveRequest)
	if reacceptForLeaveRecorder.Code != http.StatusOK {
		t.Fatalf("expected rejoin status %d, got %d with body %s", http.StatusOK, reacceptForLeaveRecorder.Code, reacceptForLeaveRecorder.Body.String())
	}
	leaveRecorder := httptest.NewRecorder()
	leaveRequest := httptest.NewRequest(http.MethodDelete, "/meetings/"+meetingBody.Meeting.ID+"/members/me", nil)
	leaveRequest.Header.Set("Authorization", "Bearer "+member.AccessToken)
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(leaveRecorder, leaveRequest)
	if leaveRecorder.Code != http.StatusNoContent {
		t.Fatalf("expected member leave status %d, got %d with body %s", http.StatusNoContent, leaveRecorder.Code, leaveRecorder.Body.String())
	}

	ownerLeaveRecorder := httptest.NewRecorder()
	ownerLeaveRequest := httptest.NewRequest(http.MethodDelete, "/meetings/"+meetingBody.Meeting.ID+"/members/me", nil)
	ownerLeaveRequest.Header.Set("Authorization", "Bearer "+owner.AccessToken)
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(ownerLeaveRecorder, ownerLeaveRequest)
	if ownerLeaveRecorder.Code != http.StatusConflict {
		t.Fatalf("expected owner leave conflict %d, got %d with body %s", http.StatusConflict, ownerLeaveRecorder.Code, ownerLeaveRecorder.Body.String())
	}
}

func TestMeetingInviteAcceptFallsBackToLegacyTripInvites(t *testing.T) {
	backend := newFakeAuthBackend()
	owner := loginTestUserSession(t, backend, "trip-invite-owner", "민수")
	member := loginTestUserSession(t, backend, "trip-invite-member", "지은")
	tripID := createTestTrip(t, backend, owner.AccessToken)

	inviteRecorder := httptest.NewRecorder()
	inviteRequest := httptest.NewRequest(http.MethodPost, "/trips/"+tripID+"/invites", nil)
	inviteRequest.Header.Set("Authorization", "Bearer "+owner.AccessToken)
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(inviteRecorder, inviteRequest)
	if inviteRecorder.Code != http.StatusCreated {
		t.Fatalf("expected trip invite status %d, got %d with body %s", http.StatusCreated, inviteRecorder.Code, inviteRecorder.Body.String())
	}
	var inviteBody struct {
		Invite struct {
			Token string `json:"token"`
		} `json:"invite"`
	}
	if err := json.NewDecoder(inviteRecorder.Body).Decode(&inviteBody); err != nil {
		t.Fatalf("decode trip invite: %v", err)
	}

	acceptRecorder := httptest.NewRecorder()
	acceptRequest := httptest.NewRequest(http.MethodPost, "/invites/"+inviteBody.Invite.Token+"/accept", nil)
	acceptRequest.Header.Set("Authorization", "Bearer "+member.AccessToken)
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(acceptRecorder, acceptRequest)
	if acceptRecorder.Code != http.StatusOK {
		t.Fatalf("expected trip accept status %d, got %d with body %s", http.StatusOK, acceptRecorder.Code, acceptRecorder.Body.String())
	}
	var acceptBody struct {
		Scope  string `json:"scope"`
		TripID string `json:"tripId"`
		Role   string `json:"role"`
	}
	if err := json.NewDecoder(acceptRecorder.Body).Decode(&acceptBody); err != nil {
		t.Fatalf("decode trip accept response: %v", err)
	}
	if acceptBody.Scope != "trip" || acceptBody.TripID != tripID || acceptBody.Role != "member" {
		t.Fatalf("unexpected trip fallback response: %#v", acceptBody)
	}
}

func TestCreateTripHandler(t *testing.T) {
	backend := newFakeAuthBackend()
	accessToken := loginTestUser(t, backend)

	requestBody := []byte(`{
		"name":"  오사카 3박 4일  ",
		"startDate":"2026-07-10",
		"endDate":"2026-07-13",
		"defaultCurrency":"JPY",
		"defaultTravelMode":"driving",
		"destinations":[{
			"cityName":"오사카",
			"countryName":"일본",
			"countryCode":"JP",
			"displayName":"오사카, 일본",
			"latitude":34.6937,
			"longitude":135.5023,
			"radiusMeters":25000,
			"provider":"google",
			"providerPlaceId":"google-city-osaka"
		}]
	}`)
	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodPost, "/trips", bytes.NewReader(requestBody))
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("Authorization", "Bearer "+accessToken)

	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(recorder, request)

	if recorder.Code != http.StatusCreated {
		t.Fatalf("expected status %d, got %d with body %s", http.StatusCreated, recorder.Code, recorder.Body.String())
	}

	var body struct {
		Trip struct {
			Name              string `json:"name"`
			StartDate         string `json:"startDate"`
			EndDate           string `json:"endDate"`
			DefaultCurrency   string `json:"defaultCurrency"`
			DefaultTravelMode string `json:"defaultTravelMode"`
			CreatedBy         string `json:"createdBy"`
			EventContext      *struct {
				EventID           string `json:"eventId"`
				MeetingID         string `json:"meetingId"`
				MeetingName       string `json:"meetingName"`
				MeetingVisibility string `json:"meetingVisibility"`
			} `json:"eventContext"`
			Destinations []struct {
				DisplayName     string `json:"displayName"`
				ProviderPlaceID string `json:"providerPlaceId"`
				SortOrder       int    `json:"sortOrder"`
			} `json:"destinations"`
		} `json:"trip"`
		OwnerParticipant struct {
			Role        string `json:"role"`
			DisplayName string `json:"displayName"`
			UserID      string `json:"userId"`
		} `json:"ownerParticipant"`
	}
	if err := json.NewDecoder(recorder.Body).Decode(&body); err != nil {
		t.Fatalf("decode response: %v", err)
	}
	if body.Trip.Name != "오사카 3박 4일" {
		t.Fatalf("expected trimmed name, got %q", body.Trip.Name)
	}
	if body.Trip.StartDate != "2026-07-10" || body.Trip.EndDate != "2026-07-13" {
		t.Fatalf("unexpected dates: %#v", body.Trip)
	}
	if body.Trip.DefaultCurrency != "JPY" {
		t.Fatalf("expected JPY, got %q", body.Trip.DefaultCurrency)
	}
	if body.Trip.DefaultTravelMode != "driving" {
		t.Fatalf("expected driving, got %q", body.Trip.DefaultTravelMode)
	}
	if body.Trip.CreatedBy != "user-1" {
		t.Fatalf("expected createdBy user-1, got %q", body.Trip.CreatedBy)
	}
	if body.Trip.EventContext == nil || body.Trip.EventContext.EventID == "" || body.Trip.EventContext.MeetingID == "" || body.Trip.EventContext.MeetingName != "오사카 3박 4일" || body.Trip.EventContext.MeetingVisibility != "one_off" {
		t.Fatalf("expected one-off event context on created trip, got %#v", body.Trip.EventContext)
	}

	oneOffMeetingRecorder := httptest.NewRecorder()
	oneOffMeetingRequest := httptest.NewRequest(http.MethodGet, "/meetings/"+body.Trip.EventContext.MeetingID, nil)
	oneOffMeetingRequest.Header.Set("Authorization", "Bearer "+accessToken)
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(oneOffMeetingRecorder, oneOffMeetingRequest)
	if oneOffMeetingRecorder.Code != http.StatusNotFound {
		t.Fatalf("expected one-off meeting detail status %d, got %d with body %s", http.StatusNotFound, oneOffMeetingRecorder.Code, oneOffMeetingRecorder.Body.String())
	}
	if len(body.Trip.Destinations) != 1 || body.Trip.Destinations[0].DisplayName != "오사카, 일본" || body.Trip.Destinations[0].ProviderPlaceID != "google-city-osaka" || body.Trip.Destinations[0].SortOrder != 0 {
		t.Fatalf("expected created trip destination in response, got %#v", body.Trip.Destinations)
	}
	if body.OwnerParticipant.Role != "owner" {
		t.Fatalf("expected owner role, got %q", body.OwnerParticipant.Role)
	}
	if body.OwnerParticipant.DisplayName != "민수" {
		t.Fatalf("expected display name snapshot 민수, got %q", body.OwnerParticipant.DisplayName)
	}
	if body.OwnerParticipant.UserID != "user-1" {
		t.Fatalf("expected owner user user-1, got %q", body.OwnerParticipant.UserID)
	}
}

func TestCreateTripHandlerAcceptsMeetingContext(t *testing.T) {
	backend := newFakeAuthBackend()
	accessToken := loginTestUser(t, backend)
	tests := []struct {
		name               string
		meetingContextJSON string
		wantMeetingID      string
		wantMeetingName    string
	}{
		{
			name:               "existing meeting",
			meetingContextJSON: `{"mode":"existing","meetingId":"00000000-0000-0000-0000-000000000099"}`,
			wantMeetingID:      "00000000-0000-0000-0000-000000000099",
			wantMeetingName:    "기존 모임",
		},
		{
			name:               "new saved meeting",
			meetingContextJSON: `{"mode":"new_saved","meetingName":"여름 정산 모임"}`,
			wantMeetingName:    "여름 정산 모임",
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			requestBody := []byte(`{
				"name":"오사카 3박 4일",
				"startDate":"2026-07-10",
				"endDate":"2026-07-13",
				"defaultCurrency":"JPY",
				"meetingContext":` + tt.meetingContextJSON + `,
				"destinations":[{
					"cityName":"오사카",
					"countryName":"일본",
					"countryCode":"JP",
					"displayName":"오사카, 일본",
					"latitude":34.6937,
					"longitude":135.5023,
					"radiusMeters":25000,
					"provider":"google",
					"providerPlaceId":"google-city-osaka"
				}]
			}`)
			recorder := httptest.NewRecorder()
			request := httptest.NewRequest(http.MethodPost, "/trips", bytes.NewReader(requestBody))
			request.Header.Set("Content-Type", "application/json")
			request.Header.Set("Authorization", "Bearer "+accessToken)

			NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(recorder, request)

			if recorder.Code != http.StatusCreated {
				t.Fatalf("expected status %d, got %d with body %s", http.StatusCreated, recorder.Code, recorder.Body.String())
			}
			var body struct {
				Trip struct {
					EventContext *struct {
						MeetingID         string `json:"meetingId"`
						MeetingName       string `json:"meetingName"`
						MeetingVisibility string `json:"meetingVisibility"`
					} `json:"eventContext"`
				} `json:"trip"`
			}
			if err := json.NewDecoder(recorder.Body).Decode(&body); err != nil {
				t.Fatalf("decode response: %v", err)
			}
			if body.Trip.EventContext == nil || body.Trip.EventContext.MeetingVisibility != "saved" || body.Trip.EventContext.MeetingName != tt.wantMeetingName {
				t.Fatalf("unexpected event context: %#v", body.Trip.EventContext)
			}
			if tt.wantMeetingID != "" && body.Trip.EventContext.MeetingID != tt.wantMeetingID {
				t.Fatalf("expected meeting id %q, got %q", tt.wantMeetingID, body.Trip.EventContext.MeetingID)
			}
		})
	}
}

func TestCreateTripRequiresAuth(t *testing.T) {
	backend := newFakeAuthBackend()
	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodPost, "/trips", bytes.NewReader([]byte(`{
		"name":"오사카",
		"startDate":"2026-07-10",
		"endDate":"2026-07-13",
		"defaultCurrency":"JPY"
	}`)))
	request.Header.Set("Content-Type", "application/json")

	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(recorder, request)

	if recorder.Code != http.StatusUnauthorized {
		t.Fatalf("expected status %d, got %d with body %s", http.StatusUnauthorized, recorder.Code, recorder.Body.String())
	}
}

func TestCreateTripValidation(t *testing.T) {
	backend := newFakeAuthBackend()
	accessToken := loginTestUser(t, backend)
	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodPost, "/trips", bytes.NewReader([]byte(`{
		"name":"오사카",
		"startDate":"2026-07-13",
		"endDate":"2026-07-10",
		"defaultCurrency":"JPY",
		"defaultTravelMode":"transit"
	}`)))
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("Authorization", "Bearer "+accessToken)

	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(recorder, request)

	if recorder.Code != http.StatusBadRequest {
		t.Fatalf("expected status %d, got %d with body %s", http.StatusBadRequest, recorder.Code, recorder.Body.String())
	}

	var body struct {
		Error struct {
			Code string `json:"code"`
		} `json:"error"`
	}
	if err := json.NewDecoder(recorder.Body).Decode(&body); err != nil {
		t.Fatalf("decode response: %v", err)
	}
	if body.Error.Code != "VALIDATION_ERROR" {
		t.Fatalf("expected VALIDATION_ERROR, got %q", body.Error.Code)
	}
}

func TestListTripsHandler(t *testing.T) {
	backend := newFakeAuthBackend()
	accessToken := loginTestUser(t, backend)
	backend.listedTrips = []tripdomain.ListItem{
		{
			ID:               "trip-2",
			Name:             "도쿄 2박 3일",
			StartDate:        "2026-08-10",
			EndDate:          "2026-08-12",
			DefaultCurrency:  "JPY",
			JoinedAt:         time.Date(2026, 6, 23, 15, 0, 0, 0, time.UTC),
			CreatedAt:        time.Date(2026, 6, 22, 15, 0, 0, 0, time.UTC),
			MyRole:           tripdomain.RoleMember,
			ParticipantCount: 3,
		},
		{
			ID:               "trip-1",
			Name:             "오사카 3박 4일",
			StartDate:        "2026-07-10",
			EndDate:          "2026-07-13",
			DefaultCurrency:  "JPY",
			JoinedAt:         time.Date(2026, 6, 21, 15, 0, 0, 0, time.UTC),
			CreatedAt:        time.Date(2026, 6, 21, 15, 0, 0, 0, time.UTC),
			MyRole:           tripdomain.RoleOwner,
			ParticipantCount: 1,
		},
	}

	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodGet, "/trips", nil)
	request.Header.Set("Authorization", "Bearer "+accessToken)

	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(recorder, request)

	if recorder.Code != http.StatusOK {
		t.Fatalf("expected status %d, got %d with body %s", http.StatusOK, recorder.Code, recorder.Body.String())
	}
	if backend.listTripsUserID != "user-1" {
		t.Fatalf("expected list user user-1, got %q", backend.listTripsUserID)
	}

	var body struct {
		Trips []map[string]interface{} `json:"trips"`
	}
	if err := json.NewDecoder(recorder.Body).Decode(&body); err != nil {
		t.Fatalf("decode response: %v", err)
	}
	if len(body.Trips) != 2 {
		t.Fatalf("expected two trips, got %#v", body.Trips)
	}
	if body.Trips[0]["id"] != "trip-2" || body.Trips[1]["id"] != "trip-1" {
		t.Fatalf("unexpected trip order: %#v", body.Trips)
	}
	if body.Trips[0]["name"] != "도쿄 2박 3일" || body.Trips[0]["startDate"] != "2026-08-10" || body.Trips[0]["endDate"] != "2026-08-12" {
		t.Fatalf("unexpected first trip body: %#v", body.Trips[0])
	}
	if body.Trips[0]["defaultCurrency"] != "JPY" || body.Trips[0]["joinedAt"] == "" || body.Trips[0]["createdAt"] == "" {
		t.Fatalf("expected currency, joinedAt, and createdAt in first trip body: %#v", body.Trips[0])
	}
	if body.Trips[0]["myRole"] != "member" || body.Trips[0]["participantCount"] != float64(3) {
		t.Fatalf("expected role and participant count in first trip body: %#v", body.Trips[0])
	}
	if _, ok := body.Trips[0]["updatedAt"]; ok {
		t.Fatalf("list response must not include updatedAt: %#v", body.Trips[0])
	}
	if _, ok := body.Trips[0]["createdBy"]; ok {
		t.Fatalf("list response must not include createdBy: %#v", body.Trips[0])
	}
}

func TestGetMySettlementSummaryHandler(t *testing.T) {
	backend := newFakeAuthBackend()
	accessToken := loginTestUser(t, backend)
	tripID := createTestTrip(t, backend, accessToken)
	currentParticipant := backend.participants[tripID][0]
	friendParticipant := tripdomain.Participant{ID: testUUID(9002), TripID: tripID, UserID: "friend-1", Role: tripdomain.RoleMember, DisplayName: "지영", JoinedAt: currentParticipant.JoinedAt.Add(time.Hour)}
	backend.participants[tripID] = append(backend.participants[tripID], friendParticipant)
	backend.dayExpenses[tripID+":2026-07-10"] = []tripdomain.DayExpenseListItem{
		{
			ID:                  testUUID(9101),
			AnchorType:          "trip_day",
			TripDayID:           testStringPtr("2026-07-10"),
			ExpenseDate:         "2026-07-10",
			DisplayTitle:        "점심",
			AmountMinor:         1000,
			Currency:            "JPY",
			IncludeInSettlement: true,
			Payer:               tripdomain.ExpenseParticipantDisplay{ParticipantID: &friendParticipant.ID, DisplayName: friendParticipant.DisplayName, Source: tripdomain.ExpenseDisplaySourceLive},
			SplitPolicy:         "equal",
			CreatedAt:           time.Date(2026, 7, 10, 12, 0, 0, 0, time.UTC),
			Splits: []tripdomain.DayExpenseSplitListItem{
				{SplitOrder: 0, Participant: tripdomain.ExpenseParticipantDisplay{ParticipantID: &currentParticipant.ID, DisplayName: currentParticipant.DisplayName, Source: tripdomain.ExpenseDisplaySourceLive}, AmountMinor: 500},
				{SplitOrder: 1, Participant: tripdomain.ExpenseParticipantDisplay{ParticipantID: &friendParticipant.ID, DisplayName: friendParticipant.DisplayName, Source: tripdomain.ExpenseDisplaySourceLive}, AmountMinor: 500},
			},
		},
	}

	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodGet, "/me/settlement-summary", nil)
	request.Header.Set("Authorization", "Bearer "+accessToken)

	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(recorder, request)

	if recorder.Code != http.StatusOK {
		t.Fatalf("expected status %d, got %d with body %s", http.StatusOK, recorder.Code, recorder.Body.String())
	}
	if backend.listTripsUserID != "user-1" {
		t.Fatalf("expected list user user-1, got %q", backend.listTripsUserID)
	}

	var body struct {
		Trips []struct {
			TripID            string `json:"tripId"`
			TripName          string `json:"tripName"`
			StartDate         string `json:"startDate"`
			EndDate           string `json:"endDate"`
			DefaultCurrency   string `json:"defaultCurrency"`
			CurrencySummaries []struct {
				Currency  string `json:"currency"`
				Direction string `json:"direction"`
				NetMinor  int64  `json:"netMinor"`
			} `json:"currencySummaries"`
		} `json:"trips"`
	}
	if err := json.NewDecoder(recorder.Body).Decode(&body); err != nil {
		t.Fatalf("decode response: %v", err)
	}
	if len(body.Trips) != 1 {
		t.Fatalf("expected one settlement trip, got %#v", body.Trips)
	}
	tripSummary := body.Trips[0]
	if tripSummary.TripID != tripID || tripSummary.TripName == "" || tripSummary.StartDate != "2026-07-10" || tripSummary.EndDate != "2026-07-13" || tripSummary.DefaultCurrency != "JPY" {
		t.Fatalf("unexpected trip summary metadata: %#v", tripSummary)
	}
	if len(tripSummary.CurrencySummaries) != 1 || tripSummary.CurrencySummaries[0].Currency != "JPY" || tripSummary.CurrencySummaries[0].Direction != "send" || tripSummary.CurrencySummaries[0].NetMinor != 500 {
		t.Fatalf("unexpected currency summaries: %#v", tripSummary.CurrencySummaries)
	}
}

func TestGetMySettlementSummaryRequiresAuth(t *testing.T) {
	backend := newFakeAuthBackend()
	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodGet, "/me/settlement-summary", nil)

	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(recorder, request)

	if recorder.Code != http.StatusUnauthorized {
		t.Fatalf("expected status %d, got %d with body %s", http.StatusUnauthorized, recorder.Code, recorder.Body.String())
	}
}

func TestGetMySettlementSummaryDataInconsistent(t *testing.T) {
	backend := newFakeAuthBackend()
	accessToken := loginTestUser(t, backend)
	tripID := createTestTrip(t, backend, accessToken)
	currentParticipant := backend.participants[tripID][0]
	backend.dayExpenses[tripID+":2026-07-10"] = []tripdomain.DayExpenseListItem{
		{
			ID:                  testUUID(9201),
			AnchorType:          "trip_day",
			TripDayID:           testStringPtr("2026-07-10"),
			ExpenseDate:         "2026-07-10",
			DisplayTitle:        "점심",
			AmountMinor:         1000,
			Currency:            "JPY",
			IncludeInSettlement: true,
			Payer:               tripdomain.ExpenseParticipantDisplay{ParticipantID: &currentParticipant.ID, DisplayName: currentParticipant.DisplayName, Source: tripdomain.ExpenseDisplaySourceLive},
			SplitPolicy:         "manual",
			CreatedAt:           time.Date(2026, 7, 10, 12, 0, 0, 0, time.UTC),
			Splits:              []tripdomain.DayExpenseSplitListItem{{SplitOrder: 0, Participant: tripdomain.ExpenseParticipantDisplay{ParticipantID: &currentParticipant.ID, DisplayName: currentParticipant.DisplayName, Source: tripdomain.ExpenseDisplaySourceLive}, AmountMinor: 900}},
		},
	}

	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodGet, "/me/settlement-summary", nil)
	request.Header.Set("Authorization", "Bearer "+accessToken)

	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(recorder, request)

	if recorder.Code != http.StatusConflict {
		t.Fatalf("expected status %d, got %d with body %s", http.StatusConflict, recorder.Code, recorder.Body.String())
	}
	var body struct {
		Error struct {
			Code string `json:"code"`
		} `json:"error"`
	}
	if err := json.NewDecoder(recorder.Body).Decode(&body); err != nil {
		t.Fatalf("decode response: %v", err)
	}
	if body.Error.Code != "SETTLEMENT_SUMMARY_UNAVAILABLE" {
		t.Fatalf("expected SETTLEMENT_SUMMARY_UNAVAILABLE, got %q", body.Error.Code)
	}
}

func TestListTripsReturnsEmpty(t *testing.T) {
	backend := newFakeAuthBackend()
	accessToken := loginTestUser(t, backend)
	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodGet, "/trips", nil)
	request.Header.Set("Authorization", "Bearer "+accessToken)

	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(recorder, request)

	if recorder.Code != http.StatusOK {
		t.Fatalf("expected status %d, got %d with body %s", http.StatusOK, recorder.Code, recorder.Body.String())
	}

	var body struct {
		Trips []interface{} `json:"trips"`
	}
	if err := json.NewDecoder(recorder.Body).Decode(&body); err != nil {
		t.Fatalf("decode response: %v", err)
	}
	if len(body.Trips) != 0 {
		t.Fatalf("expected empty trips, got %#v", body.Trips)
	}
}

func TestCreateTripThenListTripsShowsCreatedTrip(t *testing.T) {
	backend := newFakeAuthBackend()
	accessToken := loginTestUser(t, backend)
	tripID := createTestTrip(t, backend, accessToken)

	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodGet, "/trips", nil)
	request.Header.Set("Authorization", "Bearer "+accessToken)

	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(recorder, request)

	if recorder.Code != http.StatusOK {
		t.Fatalf("expected status %d, got %d with body %s", http.StatusOK, recorder.Code, recorder.Body.String())
	}

	var body struct {
		Trips []struct {
			ID               string `json:"id"`
			Name             string `json:"name"`
			DefaultCurrency  string `json:"defaultCurrency"`
			JoinedAt         string `json:"joinedAt"`
			MyRole           string `json:"myRole"`
			ParticipantCount int    `json:"participantCount"`
			EventContext     *struct {
				EventID           string `json:"eventId"`
				MeetingID         string `json:"meetingId"`
				MeetingName       string `json:"meetingName"`
				MeetingVisibility string `json:"meetingVisibility"`
			} `json:"eventContext"`
		} `json:"trips"`
	}
	if err := json.NewDecoder(recorder.Body).Decode(&body); err != nil {
		t.Fatalf("decode response: %v", err)
	}
	if len(body.Trips) != 1 {
		t.Fatalf("expected one trip, got %#v", body.Trips)
	}
	if body.Trips[0].ID != tripID || body.Trips[0].Name != "오사카 3박 4일" || body.Trips[0].DefaultCurrency != "JPY" || body.Trips[0].JoinedAt == "" {
		t.Fatalf("unexpected created trip in list: %#v", body.Trips[0])
	}
	if body.Trips[0].MyRole != tripdomain.RoleOwner || body.Trips[0].ParticipantCount != 1 {
		t.Fatalf("expected owner role and participant count for created trip, got %#v", body.Trips[0])
	}
	if body.Trips[0].EventContext == nil || body.Trips[0].EventContext.EventID == "" || body.Trips[0].EventContext.MeetingVisibility != "one_off" {
		t.Fatalf("expected created trip list item to include event context, got %#v", body.Trips[0].EventContext)
	}
}

func TestListTripsReturnsCurrentUserRoleAndParticipantCount(t *testing.T) {
	backend := newFakeAuthBackend()
	ownerToken := loginTestUser(t, backend)
	tripID := createTestTrip(t, backend, ownerToken)
	memberToken := loginTestUserWithSubject(t, backend, "apple-2", "지영")
	backend.participants[tripID] = append(backend.participants[tripID], tripdomain.Participant{
		ID:          testUUID(2000),
		TripID:      tripID,
		UserID:      "user-2",
		Role:        tripdomain.RoleMember,
		DisplayName: "지영",
		JoinedAt:    time.Date(2026, 6, 22, 15, 0, 0, 0, time.UTC),
	})

	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodGet, "/trips", nil)
	request.Header.Set("Authorization", "Bearer "+memberToken)

	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(recorder, request)

	if recorder.Code != http.StatusOK {
		t.Fatalf("expected status %d, got %d with body %s", http.StatusOK, recorder.Code, recorder.Body.String())
	}

	var body struct {
		Trips []struct {
			ID               string `json:"id"`
			MyRole           string `json:"myRole"`
			ParticipantCount int    `json:"participantCount"`
		} `json:"trips"`
	}
	if err := json.NewDecoder(recorder.Body).Decode(&body); err != nil {
		t.Fatalf("decode response: %v", err)
	}
	if len(body.Trips) != 1 {
		t.Fatalf("expected one trip, got %#v", body.Trips)
	}
	if body.Trips[0].ID != tripID || body.Trips[0].MyRole != tripdomain.RoleMember || body.Trips[0].ParticipantCount != 2 {
		t.Fatalf("expected member role and accepted participant count, got %#v", body.Trips[0])
	}
}

func TestListTripsRequiresAuth(t *testing.T) {
	backend := newFakeAuthBackend()
	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodGet, "/trips", nil)

	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(recorder, request)

	if recorder.Code != http.StatusUnauthorized {
		t.Fatalf("expected status %d, got %d with body %s", http.StatusUnauthorized, recorder.Code, recorder.Body.String())
	}
}

func TestGetTripDetailHandler(t *testing.T) {
	backend := newFakeAuthBackend()
	accessToken := loginTestUser(t, backend)
	tripID := createTestTrip(t, backend, accessToken)

	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodGet, "/trips/"+tripID, nil)
	request.Header.Set("Authorization", "Bearer "+accessToken)

	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(recorder, request)

	if recorder.Code != http.StatusOK {
		t.Fatalf("expected status %d, got %d with body %s", http.StatusOK, recorder.Code, recorder.Body.String())
	}

	var body struct {
		Trip struct {
			ID              string `json:"id"`
			Name            string `json:"name"`
			StartDate       string `json:"startDate"`
			EndDate         string `json:"endDate"`
			DefaultCurrency string `json:"defaultCurrency"`
			EventContext    *struct {
				EventID           string `json:"eventId"`
				MeetingID         string `json:"meetingId"`
				MeetingName       string `json:"meetingName"`
				MeetingVisibility string `json:"meetingVisibility"`
			} `json:"eventContext"`
		} `json:"trip"`
		ParticipantSummary struct {
			TotalCount    int      `json:"totalCount"`
			PreviewNames  []string `json:"previewNames"`
			OverflowCount int      `json:"overflowCount"`
		} `json:"participantSummary"`
		Days []struct {
			Date     string `json:"date"`
			DayOrder int    `json:"dayOrder"`
		} `json:"days"`
	}
	if err := json.NewDecoder(recorder.Body).Decode(&body); err != nil {
		t.Fatalf("decode response: %v", err)
	}
	if body.Trip.ID != tripID || body.Trip.Name != "오사카 3박 4일" {
		t.Fatalf("unexpected trip: %#v", body.Trip)
	}
	if body.Trip.StartDate != "2026-07-10" || body.Trip.EndDate != "2026-07-13" || body.Trip.DefaultCurrency != "JPY" {
		t.Fatalf("unexpected trip detail: %#v", body.Trip)
	}
	if body.Trip.EventContext == nil || body.Trip.EventContext.EventID == "" || body.Trip.EventContext.MeetingName != "오사카 3박 4일" || body.Trip.EventContext.MeetingVisibility != "one_off" {
		t.Fatalf("expected trip detail event context, got %#v", body.Trip.EventContext)
	}
	if body.ParticipantSummary.TotalCount != 1 || body.ParticipantSummary.OverflowCount != 0 {
		t.Fatalf("unexpected participant summary: %#v", body.ParticipantSummary)
	}
	if len(body.ParticipantSummary.PreviewNames) != 1 || body.ParticipantSummary.PreviewNames[0] != "민수" {
		t.Fatalf("unexpected preview names: %#v", body.ParticipantSummary.PreviewNames)
	}
	if len(body.Days) != 4 {
		t.Fatalf("expected 4 trip days, got %#v", body.Days)
	}
	for index, day := range body.Days {
		expectedOrder := index + 1
		if day.DayOrder != expectedOrder {
			t.Fatalf("unexpected day %d: %#v", index, day)
		}
	}
	if body.Days[0].Date != "2026-07-10" || body.Days[3].Date != "2026-07-13" {
		t.Fatalf("unexpected day dates: %#v", body.Days)
	}
}

func TestGetTripDetailRequiresAuth(t *testing.T) {
	backend := newFakeAuthBackend()
	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodGet, "/trips/00000000-0000-0000-0000-000000000001", nil)

	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(recorder, request)

	if recorder.Code != http.StatusUnauthorized {
		t.Fatalf("expected status %d, got %d with body %s", http.StatusUnauthorized, recorder.Code, recorder.Body.String())
	}
}

func TestGetTripDetailValidation(t *testing.T) {
	backend := newFakeAuthBackend()
	accessToken := loginTestUser(t, backend)
	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodGet, "/trips/not-a-uuid", nil)
	request.Header.Set("Authorization", "Bearer "+accessToken)

	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(recorder, request)

	if recorder.Code != http.StatusBadRequest {
		t.Fatalf("expected status %d, got %d with body %s", http.StatusBadRequest, recorder.Code, recorder.Body.String())
	}
}

func TestGetTripDetailNotFound(t *testing.T) {
	backend := newFakeAuthBackend()
	accessToken := loginTestUser(t, backend)
	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodGet, "/trips/00000000-0000-0000-0000-000000000404", nil)
	request.Header.Set("Authorization", "Bearer "+accessToken)

	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(recorder, request)

	if recorder.Code != http.StatusNotFound {
		t.Fatalf("expected status %d, got %d with body %s", http.StatusNotFound, recorder.Code, recorder.Body.String())
	}
}

func TestGetTripDetailForbidden(t *testing.T) {
	backend := newFakeAuthBackend()
	ownerToken := loginTestUser(t, backend)
	tripID := createTestTrip(t, backend, ownerToken)
	nonParticipantToken := loginTestUserWithSubject(t, backend, "apple-2", "지영")

	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodGet, "/trips/"+tripID, nil)
	request.Header.Set("Authorization", "Bearer "+nonParticipantToken)

	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(recorder, request)

	if recorder.Code != http.StatusForbidden {
		t.Fatalf("expected status %d, got %d with body %s", http.StatusForbidden, recorder.Code, recorder.Body.String())
	}
}

func TestCreateTripInviteHandlerCreatesAndReusesCurrentInvite(t *testing.T) {
	backend := newFakeAuthBackend()
	accessToken := loginTestUser(t, backend)
	tripID := createTestTrip(t, backend, accessToken)

	firstRecorder := httptest.NewRecorder()
	firstRequest := httptest.NewRequest(http.MethodPost, "/trips/"+tripID+"/invites", nil)
	firstRequest.Header.Set("Authorization", "Bearer "+accessToken)

	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true, InviteBaseURL: "https://invite.i-um.test"}).ServeHTTP(firstRecorder, firstRequest)
	if firstRecorder.Code != http.StatusCreated {
		t.Fatalf("expected create invite status %d, got %d with body %s", http.StatusCreated, firstRecorder.Code, firstRecorder.Body.String())
	}

	var firstBody struct {
		Created bool `json:"created"`
		Invite  struct {
			Token     string `json:"token"`
			InviteURL string `json:"inviteUrl"`
			TripID    string `json:"tripId"`
		} `json:"invite"`
	}
	if err := json.NewDecoder(firstRecorder.Body).Decode(&firstBody); err != nil {
		t.Fatalf("decode create invite response: %v", err)
	}
	if !firstBody.Created || firstBody.Invite.Token == "" || firstBody.Invite.TripID != tripID {
		t.Fatalf("unexpected create invite body: %#v", firstBody)
	}
	if firstBody.Invite.InviteURL != "https://invite.i-um.test/invite/"+firstBody.Invite.Token {
		t.Fatalf("unexpected invite url %q", firstBody.Invite.InviteURL)
	}

	secondRecorder := httptest.NewRecorder()
	secondRequest := httptest.NewRequest(http.MethodPost, "/trips/"+tripID+"/invites", nil)
	secondRequest.Header.Set("Authorization", "Bearer "+accessToken)

	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true, InviteBaseURL: "https://invite.i-um.test"}).ServeHTTP(secondRecorder, secondRequest)
	if secondRecorder.Code != http.StatusOK {
		t.Fatalf("expected reuse invite status %d, got %d with body %s", http.StatusOK, secondRecorder.Code, secondRecorder.Body.String())
	}
	var secondBody struct {
		Created bool `json:"created"`
		Invite  struct {
			Token string `json:"token"`
		} `json:"invite"`
	}
	if err := json.NewDecoder(secondRecorder.Body).Decode(&secondBody); err != nil {
		t.Fatalf("decode reuse invite response: %v", err)
	}
	if secondBody.Created || secondBody.Invite.Token != firstBody.Invite.Token {
		t.Fatalf("expected active invite reuse, got %#v", secondBody)
	}
}

func TestCreateTripInviteValidationAuthAndAuthorization(t *testing.T) {
	backend := newFakeAuthBackend()
	ownerToken := loginTestUser(t, backend)
	memberToken := loginTestUserWithSubject(t, backend, "apple-2", "지영")
	tripID := createTestTrip(t, backend, ownerToken)
	backend.participants[tripID] = append(backend.participants[tripID], tripdomain.Participant{
		ID:          testUUID(2002),
		TripID:      tripID,
		UserID:      "user-2",
		Role:        tripdomain.RoleMember,
		DisplayName: "지영",
		JoinedAt:    time.Date(2026, 6, 22, 9, 0, 0, 0, time.UTC),
	})

	cases := []struct {
		name       string
		path       string
		token      string
		expectCode int
		expectErr  string
	}{
		{name: "auth required", path: "/trips/" + tripID + "/invites", expectCode: http.StatusUnauthorized, expectErr: "UNAUTHORIZED"},
		{name: "invalid trip id", path: "/trips/not-a-uuid/invites", token: ownerToken, expectCode: http.StatusBadRequest, expectErr: "VALIDATION_ERROR"},
		{name: "missing trip", path: "/trips/00000000-0000-0000-0000-000000000404/invites", token: ownerToken, expectCode: http.StatusNotFound, expectErr: "NOT_FOUND"},
		{name: "member forbidden", path: "/trips/" + tripID + "/invites", token: memberToken, expectCode: http.StatusForbidden, expectErr: "FORBIDDEN"},
	}

	for _, tt := range cases {
		t.Run(tt.name, func(t *testing.T) {
			recorder := httptest.NewRecorder()
			request := httptest.NewRequest(http.MethodPost, tt.path, nil)
			if tt.token != "" {
				request.Header.Set("Authorization", "Bearer "+tt.token)
			}
			NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(recorder, request)
			if recorder.Code != tt.expectCode {
				t.Fatalf("expected status %d, got %d with body %s", tt.expectCode, recorder.Code, recorder.Body.String())
			}
			var body struct {
				Error struct {
					Code string `json:"code"`
				} `json:"error"`
			}
			if err := json.NewDecoder(recorder.Body).Decode(&body); err != nil {
				t.Fatalf("decode error response: %v", err)
			}
			if body.Error.Code != tt.expectErr {
				t.Fatalf("expected error %q, got %q", tt.expectErr, body.Error.Code)
			}
		})
	}
}

func TestAcceptTripInviteHandlerCreatesAndReusesParticipant(t *testing.T) {
	backend := newFakeAuthBackend()
	ownerToken := loginTestUser(t, backend)
	tripID := createTestTrip(t, backend, ownerToken)

	inviteRecorder := httptest.NewRecorder()
	inviteRequest := httptest.NewRequest(http.MethodPost, "/trips/"+tripID+"/invites", nil)
	inviteRequest.Header.Set("Authorization", "Bearer "+ownerToken)
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true, InviteBaseURL: "https://invite.i-um.test"}).ServeHTTP(inviteRecorder, inviteRequest)
	if inviteRecorder.Code != http.StatusCreated {
		t.Fatalf("expected invite create status %d, got %d with body %s", http.StatusCreated, inviteRecorder.Code, inviteRecorder.Body.String())
	}
	var inviteBody struct {
		Invite struct {
			Token string `json:"token"`
		} `json:"invite"`
	}
	if err := json.NewDecoder(inviteRecorder.Body).Decode(&inviteBody); err != nil {
		t.Fatalf("decode invite response: %v", err)
	}

	memberSession := loginTestUserSession(t, backend, "apple-2", " 지영 ")
	acceptRecorder := httptest.NewRecorder()
	acceptRequest := httptest.NewRequest(http.MethodPost, "/invites/"+inviteBody.Invite.Token+"/accept", nil)
	acceptRequest.Header.Set("Authorization", "Bearer "+memberSession.AccessToken)
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(acceptRecorder, acceptRequest)
	if acceptRecorder.Code != http.StatusOK {
		t.Fatalf("expected accept status %d, got %d with body %s", http.StatusOK, acceptRecorder.Code, acceptRecorder.Body.String())
	}
	var acceptBody struct {
		TripID          string `json:"tripId"`
		TripName        string `json:"tripName"`
		Role            string `json:"role"`
		AlreadyAccepted bool   `json:"alreadyAccepted"`
	}
	if err := json.NewDecoder(acceptRecorder.Body).Decode(&acceptBody); err != nil {
		t.Fatalf("decode accept response: %v", err)
	}
	if acceptBody.TripID != tripID || acceptBody.TripName != "오사카 3박 4일" || acceptBody.Role != "member" || acceptBody.AlreadyAccepted {
		t.Fatalf("unexpected accept body: %#v", acceptBody)
	}
	if len(backend.participants[tripID]) != 2 || backend.participants[tripID][1].DisplayName != "지영" {
		t.Fatalf("expected owner plus trimmed member participant, got %#v", backend.participants[tripID])
	}

	listRecorder := httptest.NewRecorder()
	listRequest := httptest.NewRequest(http.MethodGet, "/trips", nil)
	listRequest.Header.Set("Authorization", "Bearer "+memberSession.AccessToken)
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(listRecorder, listRequest)
	if listRecorder.Code != http.StatusOK {
		t.Fatalf("expected member list status %d, got %d with body %s", http.StatusOK, listRecorder.Code, listRecorder.Body.String())
	}
	var listBody struct {
		Trips []struct {
			ID               string `json:"id"`
			Name             string `json:"name"`
			MyRole           string `json:"myRole"`
			ParticipantCount int    `json:"participantCount"`
		} `json:"trips"`
	}
	if err := json.NewDecoder(listRecorder.Body).Decode(&listBody); err != nil {
		t.Fatalf("decode member list response: %v", err)
	}
	if len(listBody.Trips) != 1 {
		t.Fatalf("expected accepted trip in member list, got %#v", listBody.Trips)
	}
	if listBody.Trips[0].ID != tripID || listBody.Trips[0].Name != "오사카 3박 4일" || listBody.Trips[0].MyRole != "member" || listBody.Trips[0].ParticipantCount != 2 {
		t.Fatalf("expected accepted trip to be listed as member, got %#v", listBody.Trips[0])
	}

	reuseRecorder := httptest.NewRecorder()
	reuseRequest := httptest.NewRequest(http.MethodPost, "/invites/"+inviteBody.Invite.Token+"/accept", nil)
	reuseRequest.Header.Set("Authorization", "Bearer "+memberSession.AccessToken)
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(reuseRecorder, reuseRequest)
	if reuseRecorder.Code != http.StatusOK {
		t.Fatalf("expected reuse status %d, got %d with body %s", http.StatusOK, reuseRecorder.Code, reuseRecorder.Body.String())
	}
	var reuseBody struct {
		Role            string `json:"role"`
		AlreadyAccepted bool   `json:"alreadyAccepted"`
	}
	if err := json.NewDecoder(reuseRecorder.Body).Decode(&reuseBody); err != nil {
		t.Fatalf("decode reuse response: %v", err)
	}
	if reuseBody.Role != "member" || !reuseBody.AlreadyAccepted || len(backend.participants[tripID]) != 2 {
		t.Fatalf("expected idempotent member response without duplicate, got body=%#v participants=%#v", reuseBody, backend.participants[tripID])
	}

	ownerRecorder := httptest.NewRecorder()
	ownerRequest := httptest.NewRequest(http.MethodPost, "/invites/"+inviteBody.Invite.Token+"/accept", nil)
	ownerRequest.Header.Set("Authorization", "Bearer "+ownerToken)
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(ownerRecorder, ownerRequest)
	if ownerRecorder.Code != http.StatusOK {
		t.Fatalf("expected owner status %d, got %d with body %s", http.StatusOK, ownerRecorder.Code, ownerRecorder.Body.String())
	}
	var ownerBody struct {
		Role            string `json:"role"`
		AlreadyAccepted bool   `json:"alreadyAccepted"`
	}
	if err := json.NewDecoder(ownerRecorder.Body).Decode(&ownerBody); err != nil {
		t.Fatalf("decode owner response: %v", err)
	}
	if ownerBody.Role != "owner" || !ownerBody.AlreadyAccepted {
		t.Fatalf("expected owner already accepted response, got %#v", ownerBody)
	}
}

func TestAcceptTripInviteHandlerErrors(t *testing.T) {
	backend := newFakeAuthBackend()
	ownerToken := loginTestUser(t, backend)
	tripID := createTestTrip(t, backend, ownerToken)
	memberToken := loginTestUserWithSubject(t, backend, "apple-2", "지영")

	inviteRecorder := httptest.NewRecorder()
	inviteRequest := httptest.NewRequest(http.MethodPost, "/trips/"+tripID+"/invites", nil)
	inviteRequest.Header.Set("Authorization", "Bearer "+ownerToken)
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(inviteRecorder, inviteRequest)
	if inviteRecorder.Code != http.StatusCreated {
		t.Fatalf("expected invite create status %d, got %d with body %s", http.StatusCreated, inviteRecorder.Code, inviteRecorder.Body.String())
	}
	backend.tripInvites[tripID] = tripdomain.TripInvite{
		ID:        backend.tripInvites[tripID].ID,
		TripID:    tripID,
		Token:     backend.tripInvites[tripID].Token,
		ExpiresAt: time.Now().Add(-time.Hour),
		CreatedAt: backend.tripInvites[tripID].CreatedAt,
		CreatedBy: backend.tripInvites[tripID].CreatedBy,
	}
	expiredToken := backend.tripInvites[tripID].Token

	cases := []struct {
		name       string
		path       string
		token      string
		expectCode int
		expectErr  string
	}{
		{name: "auth required", path: "/invites/valid-token-abcdefghijklmnopqrstuvwxyz123456/accept", expectCode: http.StatusUnauthorized, expectErr: "UNAUTHORIZED"},
		{name: "malformed token", path: "/invites/short/accept", token: memberToken, expectCode: http.StatusBadRequest, expectErr: "VALIDATION_ERROR"},
		{name: "missing invite", path: "/invites/missing-token-abcdefghijklmnopqrstuvwxyz1234/accept", token: memberToken, expectCode: http.StatusNotFound, expectErr: "INVITE_NOT_FOUND"},
		{name: "expired invite", path: "/invites/" + expiredToken + "/accept", token: memberToken, expectCode: http.StatusGone, expectErr: "INVITE_EXPIRED"},
	}

	for _, tt := range cases {
		t.Run(tt.name, func(t *testing.T) {
			recorder := httptest.NewRecorder()
			request := httptest.NewRequest(http.MethodPost, tt.path, nil)
			if tt.token != "" {
				request.Header.Set("Authorization", "Bearer "+tt.token)
			}
			NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(recorder, request)
			if recorder.Code != tt.expectCode {
				t.Fatalf("expected status %d, got %d with body %s", tt.expectCode, recorder.Code, recorder.Body.String())
			}
			var body struct {
				Error struct {
					Code string `json:"code"`
				} `json:"error"`
			}
			if err := json.NewDecoder(recorder.Body).Decode(&body); err != nil {
				t.Fatalf("decode error response: %v", err)
			}
			if body.Error.Code != tt.expectErr {
				t.Fatalf("expected error %q, got %q", tt.expectErr, body.Error.Code)
			}
		})
	}
}

func TestInviteFallbackPageLinksToStore(t *testing.T) {
	backend := newFakeAuthBackend()
	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodGet, "/invite/test-token", nil)
	request.Header.Set("User-Agent", "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)")

	NewRouterWithConfig(backend, Config{AppStoreURL: "https://apps.apple.com/app/test", PlayStoreURL: "https://play.google.com/store/apps/details?id=test"}).ServeHTTP(recorder, request)
	if recorder.Code != http.StatusOK {
		t.Fatalf("expected status %d, got %d", http.StatusOK, recorder.Code)
	}
	body := recorder.Body.String()
	if !strings.Contains(body, "<title>칫 Chit 초대 링크</title>") || !strings.Contains(body, "<h1>칫 Chit 앱에서 초대 링크를 열어주세요.</h1>") {
		t.Fatal("fallback title and heading must identify the app as 칫 Chit")
	}
	if !strings.Contains(body, "https://apps.apple.com/app/test") || strings.Contains(body, "https://play.google.com/store/apps/details?id=test") {
		t.Fatalf("expected iOS store-only fallback body, got %s", body)
	}
	if strings.Contains(body, "accept") {
		t.Fatalf("fallback page must not attempt web invite acceptance, got %s", body)
	}
}

func TestListTripParticipantsHandler(t *testing.T) {
	backend := newFakeAuthBackend()
	ownerToken := loginTestUser(t, backend)
	tripID := createTestTrip(t, backend, ownerToken)
	memberToken := loginTestUserWithSubject(t, backend, "apple-2", "지영")
	_ = memberToken
	backend.participants[tripID] = append(backend.participants[tripID], tripdomain.Participant{
		ID:          testUUID(2002),
		TripID:      tripID,
		UserID:      "user-2",
		Role:        tripdomain.RoleMember,
		DisplayName: "지영",
		JoinedAt:    time.Date(2026, 6, 22, 9, 0, 0, 0, time.UTC),
	})

	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodGet, "/trips/"+tripID+"/participants", nil)
	request.Header.Set("Authorization", "Bearer "+ownerToken)

	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(recorder, request)

	if recorder.Code != http.StatusOK {
		t.Fatalf("expected status %d, got %d with body %s", http.StatusOK, recorder.Code, recorder.Body.String())
	}

	var body struct {
		CurrentUserParticipantID string                   `json:"currentUserParticipantId"`
		Participants             []map[string]interface{} `json:"participants"`
	}
	if err := json.NewDecoder(recorder.Body).Decode(&body); err != nil {
		t.Fatalf("decode response: %v", err)
	}
	if body.CurrentUserParticipantID != backend.participants[tripID][0].ID {
		t.Fatalf("expected current user participant id %q, got %#v", backend.participants[tripID][0].ID, body)
	}
	if len(body.Participants) != 2 {
		t.Fatalf("expected two participants, got %#v", body.Participants)
	}
	if body.Participants[0]["participantId"] == "" || body.Participants[0]["userId"] != "user-1" || body.Participants[0]["displayName"] != "민수" || body.Participants[0]["role"] != "owner" || body.Participants[0]["joinedAt"] == "" {
		t.Fatalf("unexpected owner participant: %#v", body.Participants[0])
	}
	if body.Participants[1]["userId"] != "user-2" || body.Participants[1]["displayName"] != "지영" || body.Participants[1]["role"] != "member" {
		t.Fatalf("unexpected member participant: %#v", body.Participants[1])
	}
	for _, participant := range body.Participants {
		if _, ok := participant["tripId"]; ok {
			t.Fatalf("participant list response must not include tripId: %#v", participant)
		}
	}
}

func TestCreateTripWithSelectedMeetingParticipants(t *testing.T) {
	backend := newFakeAuthBackend()
	owner := loginTestUserSession(t, backend, "owner-selected-create", "민수")
	memberA := loginTestUserSession(t, backend, "member-a-selected-create", "지영")
	memberB := loginTestUserSession(t, backend, "member-b-selected-create", "지은")
	meetingResult, err := backend.CreateMeetingWithOwner(context.Background(), meetingdomain.CreateMeetingRecord{Name: "등산 모임", Visibility: meetingdomain.MeetingVisibilitySaved, CreatedBy: owner.UserID, OwnerDisplayName: "민수"})
	if err != nil {
		t.Fatalf("CreateMeetingWithOwner: %v", err)
	}
	memberAID := backend.addMeetingMemberForUser(t, meetingResult.Meeting.ID, memberA.UserID, "지영")
	_ = backend.addMeetingMemberForUser(t, meetingResult.Meeting.ID, memberB.UserID, "지은")

	requestBody := []byte(fmt.Sprintf(`{
		"name":"오사카 3박 4일",
		"startDate":"2026-07-10",
		"endDate":"2026-07-13",
		"defaultCurrency":"JPY",
		"defaultTravelMode":"transit",
		"meetingContext":{"mode":"existing","meetingId":%q,"participantMemberIds":[%q,%q]},
		"destinations":[{"cityName":"오사카","countryName":"일본","countryCode":"JP","displayName":"오사카, 일본","latitude":34.6937,"longitude":135.5023,"radiusMeters":25000,"provider":"google","providerPlaceId":"google-city-osaka-selected"}]
	}`, meetingResult.Meeting.ID, meetingResult.OwnerMember.ID, memberAID))
	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodPost, "/trips", bytes.NewReader(requestBody))
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("Authorization", "Bearer "+owner.AccessToken)

	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(recorder, request)

	if recorder.Code != http.StatusCreated {
		t.Fatalf("expected create trip status %d, got %d with body %s", http.StatusCreated, recorder.Code, recorder.Body.String())
	}
	var body struct {
		Trip struct {
			ID string `json:"id"`
		} `json:"trip"`
	}
	if err := json.NewDecoder(recorder.Body).Decode(&body); err != nil {
		t.Fatalf("decode create trip: %v", err)
	}
	participants := backend.participants[body.Trip.ID]
	if len(participants) != 2 {
		t.Fatalf("expected selected owner/member participants only, got %#v", participants)
	}
	for _, participant := range participants {
		if participant.UserID == memberB.UserID {
			t.Fatalf("expected unselected meeting member not to become trip participant: %#v", participants)
		}
	}
}

func TestReplaceTripParticipantsHandler(t *testing.T) {
	backend := newFakeAuthBackend()
	owner := loginTestUserSession(t, backend, "owner-selected-replace", "민수")
	memberA := loginTestUserSession(t, backend, "member-a-selected-replace", "지영")
	memberB := loginTestUserSession(t, backend, "member-b-selected-replace", "지은")
	meetingResult, err := backend.CreateMeetingWithOwner(context.Background(), meetingdomain.CreateMeetingRecord{Name: "정산 모임", Visibility: meetingdomain.MeetingVisibilitySaved, CreatedBy: owner.UserID, OwnerDisplayName: "민수"})
	if err != nil {
		t.Fatalf("CreateMeetingWithOwner: %v", err)
	}
	_ = backend.addMeetingMemberForUser(t, meetingResult.Meeting.ID, memberA.UserID, "지영")
	memberBID := backend.addMeetingMemberForUser(t, meetingResult.Meeting.ID, memberB.UserID, "지은")
	tripID := createTestTripInMeeting(t, backend, owner.AccessToken, meetingResult.Meeting.ID)

	requestBody := []byte(fmt.Sprintf(`{"participantMemberIds":[%q,%q]}`, meetingResult.OwnerMember.ID, memberBID))
	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodPut, "/trips/"+tripID+"/participants", bytes.NewReader(requestBody))
	request.Header.Set("Authorization", "Bearer "+owner.AccessToken)
	request.Header.Set("Content-Type", "application/json")

	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(recorder, request)

	if recorder.Code != http.StatusOK {
		t.Fatalf("expected replace status %d, got %d with body %s", http.StatusOK, recorder.Code, recorder.Body.String())
	}
	var body struct {
		CurrentUserParticipantID string `json:"currentUserParticipantId"`
		Participants             []struct {
			ParticipantID string `json:"participantId"`
			UserID        string `json:"userId"`
			DisplayName   string `json:"displayName"`
			Role          string `json:"role"`
		} `json:"participants"`
	}
	if err := json.NewDecoder(recorder.Body).Decode(&body); err != nil {
		t.Fatalf("decode replace participants: %v", err)
	}
	if body.CurrentUserParticipantID == "" || len(body.Participants) != 2 {
		t.Fatalf("expected current user and two participants, got %#v", body)
	}
	for _, participant := range body.Participants {
		if participant.UserID == memberA.UserID {
			t.Fatalf("expected member A removed from trip participants, got %#v", body.Participants)
		}
	}
}

func TestPromoteTripMeetingHandlerPromotesOneOffMeeting(t *testing.T) {
	backend := newFakeAuthBackend()
	owner := loginTestUserSession(t, backend, "owner-promote-one-off", "민수")
	tripID := createTestTrip(t, backend, owner.AccessToken)
	beforeMeetingID := backend.trips[tripID].EventContext.MeetingID

	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodPost, "/trips/"+tripID+"/meeting/promotion", bytes.NewReader([]byte(`{"meetingName":"  성수 저녁 모임  "}`)))
	request.Header.Set("Authorization", "Bearer "+owner.AccessToken)
	request.Header.Set("Content-Type", "application/json")

	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(recorder, request)

	if recorder.Code != http.StatusOK {
		t.Fatalf("expected promote status %d, got %d with body %s", http.StatusOK, recorder.Code, recorder.Body.String())
	}
	var body struct {
		Trip struct {
			ID           string `json:"id"`
			EventContext struct {
				MeetingID         string `json:"meetingId"`
				MeetingName       string `json:"meetingName"`
				MeetingVisibility string `json:"meetingVisibility"`
			} `json:"eventContext"`
		} `json:"trip"`
		Meeting struct {
			ID         string `json:"id"`
			Name       string `json:"name"`
			Visibility string `json:"visibility"`
		} `json:"meeting"`
	}
	if err := json.NewDecoder(recorder.Body).Decode(&body); err != nil {
		t.Fatalf("decode promote response: %v", err)
	}
	if body.Trip.ID != tripID || body.Trip.EventContext.MeetingID != beforeMeetingID || body.Trip.EventContext.MeetingVisibility != "saved" || body.Trip.EventContext.MeetingName != "성수 저녁 모임" {
		t.Fatalf("unexpected promoted trip response: %#v", body.Trip)
	}
	if body.Meeting.ID != beforeMeetingID || body.Meeting.Name != "성수 저녁 모임" || body.Meeting.Visibility != "saved" {
		t.Fatalf("unexpected promoted meeting response: %#v", body.Meeting)
	}

	listRecorder := httptest.NewRecorder()
	listRequest := httptest.NewRequest(http.MethodGet, "/meetings", nil)
	listRequest.Header.Set("Authorization", "Bearer "+owner.AccessToken)
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(listRecorder, listRequest)
	if listRecorder.Code != http.StatusOK {
		t.Fatalf("expected list meetings status %d, got %d with body %s", http.StatusOK, listRecorder.Code, listRecorder.Body.String())
	}
	if !strings.Contains(listRecorder.Body.String(), "성수 저녁 모임") {
		t.Fatalf("expected promoted meeting in saved meeting list, got %s", listRecorder.Body.String())
	}
}

func TestPromoteTripMeetingHandlerErrors(t *testing.T) {
	backend := newFakeAuthBackend()
	owner := loginTestUserSession(t, backend, "owner-promote-errors", "민수")
	member := loginTestUserSession(t, backend, "member-promote-errors", "지은")
	oneOffTripID := createTestTrip(t, backend, owner.AccessToken)
	meetingResult, err := backend.CreateMeetingWithOwner(context.Background(), meetingdomain.CreateMeetingRecord{Name: "정식 모임", Visibility: meetingdomain.MeetingVisibilitySaved, CreatedBy: owner.UserID, OwnerDisplayName: "민수"})
	if err != nil {
		t.Fatalf("CreateMeetingWithOwner: %v", err)
	}
	savedTripID := createTestTripInMeeting(t, backend, owner.AccessToken, meetingResult.Meeting.ID)

	tests := []struct {
		name       string
		tripID     string
		token      string
		body       string
		wantStatus int
	}{
		{name: "invalid trip", tripID: "bad", token: owner.AccessToken, body: `{"meetingName":"성수 저녁 모임"}`, wantStatus: http.StatusBadRequest},
		{name: "blank name", tripID: oneOffTripID, token: owner.AccessToken, body: `{"meetingName":"   "}`, wantStatus: http.StatusBadRequest},
		{name: "forbidden", tripID: oneOffTripID, token: member.AccessToken, body: `{"meetingName":"성수 저녁 모임"}`, wantStatus: http.StatusForbidden},
		{name: "saved trip conflict", tripID: savedTripID, token: owner.AccessToken, body: `{"meetingName":"성수 저녁 모임"}`, wantStatus: http.StatusConflict},
		{name: "missing trip", tripID: "00000000-0000-0000-0000-000000000404", token: owner.AccessToken, body: `{"meetingName":"성수 저녁 모임"}`, wantStatus: http.StatusNotFound},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			recorder := httptest.NewRecorder()
			request := httptest.NewRequest(http.MethodPost, "/trips/"+tt.tripID+"/meeting/promotion", strings.NewReader(tt.body))
			request.Header.Set("Authorization", "Bearer "+tt.token)
			request.Header.Set("Content-Type", "application/json")
			NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(recorder, request)
			if recorder.Code != tt.wantStatus {
				t.Fatalf("expected status %d, got %d with body %s", tt.wantStatus, recorder.Code, recorder.Body.String())
			}
		})
	}
}

func TestListTripParticipantsRequiresAuth(t *testing.T) {
	backend := newFakeAuthBackend()
	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodGet, "/trips/00000000-0000-0000-0000-000000000001/participants", nil)

	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(recorder, request)

	if recorder.Code != http.StatusUnauthorized {
		t.Fatalf("expected status %d, got %d with body %s", http.StatusUnauthorized, recorder.Code, recorder.Body.String())
	}
}

func TestListTripParticipantsValidation(t *testing.T) {
	backend := newFakeAuthBackend()
	accessToken := loginTestUser(t, backend)
	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodGet, "/trips/not-a-uuid/participants", nil)
	request.Header.Set("Authorization", "Bearer "+accessToken)

	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(recorder, request)

	if recorder.Code != http.StatusBadRequest {
		t.Fatalf("expected status %d, got %d with body %s", http.StatusBadRequest, recorder.Code, recorder.Body.String())
	}
}

func TestListTripParticipantsNotFound(t *testing.T) {
	backend := newFakeAuthBackend()
	accessToken := loginTestUser(t, backend)
	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodGet, "/trips/00000000-0000-0000-0000-000000000404/participants", nil)
	request.Header.Set("Authorization", "Bearer "+accessToken)

	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(recorder, request)

	if recorder.Code != http.StatusNotFound {
		t.Fatalf("expected status %d, got %d with body %s", http.StatusNotFound, recorder.Code, recorder.Body.String())
	}
}

func TestListTripParticipantsForbidden(t *testing.T) {
	backend := newFakeAuthBackend()
	ownerToken := loginTestUser(t, backend)
	tripID := createTestTrip(t, backend, ownerToken)
	nonParticipantToken := loginTestUserWithSubject(t, backend, "apple-2", "지영")

	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodGet, "/trips/"+tripID+"/participants", nil)
	request.Header.Set("Authorization", "Bearer "+nonParticipantToken)

	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(recorder, request)

	if recorder.Code != http.StatusForbidden {
		t.Fatalf("expected status %d, got %d with body %s", http.StatusForbidden, recorder.Code, recorder.Body.String())
	}
}

func TestGetTripSettlementHandler(t *testing.T) {
	backend := newFakeAuthBackend()
	accessToken := loginTestUser(t, backend)
	tripID := createTestTrip(t, backend, accessToken)
	ownerParticipant := backend.participants[tripID][0]
	memberParticipantID := testUUID(2202)
	backend.participants[tripID] = append(backend.participants[tripID], tripdomain.Participant{
		ID:          memberParticipantID,
		TripID:      tripID,
		UserID:      "user-2",
		Role:        tripdomain.RoleMember,
		DisplayName: "지영",
		JoinedAt:    ownerParticipant.JoinedAt.Add(time.Hour),
	})

	ownerID := ownerParticipant.ID
	backend.dayExpenses[tripID+":2026-07-10"] = []tripdomain.DayExpenseListItem{
		{
			ID:                  testUUID(3301),
			AmountMinor:         1000,
			Currency:            "JPY",
			IncludeInSettlement: true,
			Payer:               tripdomain.ExpenseParticipantDisplay{ParticipantID: &ownerID, DisplayName: "민수", Source: tripdomain.ExpenseDisplaySourceLive},
			Splits: []tripdomain.DayExpenseSplitListItem{
				{SplitOrder: 1, Participant: tripdomain.ExpenseParticipantDisplay{ParticipantID: &ownerID, DisplayName: "민수", Source: tripdomain.ExpenseDisplaySourceLive}, AmountMinor: 500},
				{SplitOrder: 2, Participant: tripdomain.ExpenseParticipantDisplay{ParticipantID: &memberParticipantID, DisplayName: "지영", Source: tripdomain.ExpenseDisplaySourceLive}, AmountMinor: 500},
			},
			CreatedAt: time.Date(2026, 7, 10, 12, 0, 0, 0, time.UTC),
		},
	}

	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodGet, "/trips/"+tripID+"/settlement", nil)
	request.Header.Set("Authorization", "Bearer "+accessToken)

	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(recorder, request)

	if recorder.Code != http.StatusOK {
		t.Fatalf("expected status %d, got %d with body %s", http.StatusOK, recorder.Code, recorder.Body.String())
	}
	var body struct {
		TripID            string `json:"tripId"`
		DefaultCurrency   string `json:"defaultCurrency"`
		CurrencySummaries []struct {
			Currency        string `json:"currency"`
			TotalPaidMinor  int64  `json:"totalPaidMinor"`
			TotalShareMinor int64  `json:"totalShareMinor"`
			Balances        []struct {
				Participant struct {
					ParticipantID     *string `json:"participantId"`
					DisplayName       string  `json:"displayName"`
					ParticipantStatus string  `json:"participantStatus"`
				} `json:"participant"`
				PaidMinor  int64 `json:"paidMinor"`
				ShareMinor int64 `json:"shareMinor"`
				NetMinor   int64 `json:"netMinor"`
			} `json:"balances"`
			SuggestedTransfers []struct {
				AmountMinor     int64 `json:"amountMinor"`
				FromParticipant struct {
					ParticipantID *string `json:"participantId"`
					DisplayName   string  `json:"displayName"`
				} `json:"fromParticipant"`
				ToParticipant struct {
					ParticipantID *string `json:"participantId"`
					DisplayName   string  `json:"displayName"`
				} `json:"toParticipant"`
			} `json:"suggestedTransfers"`
		} `json:"currencySummaries"`
	}
	if err := json.NewDecoder(recorder.Body).Decode(&body); err != nil {
		t.Fatalf("decode settlement response: %v", err)
	}
	if body.TripID != tripID || body.DefaultCurrency != "JPY" || len(body.CurrencySummaries) != 1 {
		t.Fatalf("unexpected settlement body: %#v", body)
	}
	summary := body.CurrencySummaries[0]
	if summary.Currency != "JPY" || summary.TotalPaidMinor != 1000 || summary.TotalShareMinor != 1000 || len(summary.Balances) != 2 || len(summary.SuggestedTransfers) != 1 {
		t.Fatalf("unexpected settlement summary: %#v", summary)
	}
	if summary.SuggestedTransfers[0].FromParticipant.DisplayName != "지영" || summary.SuggestedTransfers[0].ToParticipant.DisplayName != "민수" || summary.SuggestedTransfers[0].AmountMinor != 500 {
		t.Fatalf("unexpected transfer: %#v", summary.SuggestedTransfers[0])
	}
}

func TestGetTripSettlementDataInconsistent(t *testing.T) {
	backend := newFakeAuthBackend()
	accessToken := loginTestUser(t, backend)
	tripID := createTestTrip(t, backend, accessToken)
	ownerParticipant := backend.participants[tripID][0]
	ownerID := ownerParticipant.ID
	backend.dayExpenses[tripID+":2026-07-10"] = []tripdomain.DayExpenseListItem{
		{
			ID:                  testUUID(3301),
			AmountMinor:         1000,
			Currency:            "JPY",
			IncludeInSettlement: true,
			Payer:               tripdomain.ExpenseParticipantDisplay{ParticipantID: &ownerID, DisplayName: "민수", Source: tripdomain.ExpenseDisplaySourceLive},
			Splits: []tripdomain.DayExpenseSplitListItem{
				{SplitOrder: 1, Participant: tripdomain.ExpenseParticipantDisplay{ParticipantID: &ownerID, DisplayName: "민수", Source: tripdomain.ExpenseDisplaySourceLive}, AmountMinor: 999},
			},
			CreatedAt: time.Date(2026, 7, 10, 12, 0, 0, 0, time.UTC),
		},
	}

	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodGet, "/trips/"+tripID+"/settlement", nil)
	request.Header.Set("Authorization", "Bearer "+accessToken)

	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(recorder, request)

	if recorder.Code != http.StatusConflict {
		t.Fatalf("expected status %d, got %d with body %s", http.StatusConflict, recorder.Code, recorder.Body.String())
	}
	var body struct {
		Error struct {
			Code    string `json:"code"`
			Message string `json:"message"`
		} `json:"error"`
	}
	if err := json.NewDecoder(recorder.Body).Decode(&body); err != nil {
		t.Fatalf("decode error response: %v", err)
	}
	if body.Error.Code != "SETTLEMENT_DATA_INCONSISTENT" {
		t.Fatalf("unexpected error body: %#v", body)
	}
}

func TestRemoveTripParticipantHandlerRemovesMemberAndAllowsReinvite(t *testing.T) {
	backend := newFakeAuthBackend()
	ownerToken := loginTestUser(t, backend)
	tripID := createTestTrip(t, backend, ownerToken)
	memberSession := loginTestUserSession(t, backend, "apple-2", "지영")
	memberParticipantID := testUUID(2002)
	backend.participants[tripID] = append(backend.participants[tripID], tripdomain.Participant{
		ID:          memberParticipantID,
		TripID:      tripID,
		UserID:      memberSession.UserID,
		Role:        tripdomain.RoleMember,
		DisplayName: "지영",
		JoinedAt:    time.Date(2026, 6, 22, 9, 0, 0, 0, time.UTC),
	})

	inviteRecorder := httptest.NewRecorder()
	inviteRequest := httptest.NewRequest(http.MethodPost, "/trips/"+tripID+"/invites", nil)
	inviteRequest.Header.Set("Authorization", "Bearer "+ownerToken)
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(inviteRecorder, inviteRequest)
	if inviteRecorder.Code != http.StatusCreated {
		t.Fatalf("expected invite create status %d, got %d with body %s", http.StatusCreated, inviteRecorder.Code, inviteRecorder.Body.String())
	}
	var inviteBody struct {
		Invite struct {
			Token string `json:"token"`
		} `json:"invite"`
	}
	if err := json.NewDecoder(inviteRecorder.Body).Decode(&inviteBody); err != nil {
		t.Fatalf("decode invite response: %v", err)
	}

	removeRecorder := httptest.NewRecorder()
	removeRequest := httptest.NewRequest(http.MethodDelete, "/trips/"+tripID+"/participants/"+memberParticipantID, nil)
	removeRequest.Header.Set("Authorization", "Bearer "+ownerToken)
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(removeRecorder, removeRequest)
	if removeRecorder.Code != http.StatusNoContent {
		t.Fatalf("expected remove status %d, got %d with body %s", http.StatusNoContent, removeRecorder.Code, removeRecorder.Body.String())
	}
	if removeRecorder.Body.Len() != 0 {
		t.Fatalf("expected empty remove body, got %q", removeRecorder.Body.String())
	}
	if len(backend.participants[tripID]) != 1 || backend.participants[tripID][0].Role != tripdomain.RoleOwner {
		t.Fatalf("expected only owner participant after removal, got %#v", backend.participants[tripID])
	}

	retryRecorder := httptest.NewRecorder()
	retryRequest := httptest.NewRequest(http.MethodDelete, "/trips/"+tripID+"/participants/"+memberParticipantID, nil)
	retryRequest.Header.Set("Authorization", "Bearer "+ownerToken)
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(retryRecorder, retryRequest)
	if retryRecorder.Code != http.StatusNotFound {
		t.Fatalf("expected retry after successful removal status %d, got %d with body %s", http.StatusNotFound, retryRecorder.Code, retryRecorder.Body.String())
	}

	listRecorder := httptest.NewRecorder()
	listRequest := httptest.NewRequest(http.MethodGet, "/trips", nil)
	listRequest.Header.Set("Authorization", "Bearer "+memberSession.AccessToken)
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(listRecorder, listRequest)
	if listRecorder.Code != http.StatusOK {
		t.Fatalf("expected member list status %d, got %d with body %s", http.StatusOK, listRecorder.Code, listRecorder.Body.String())
	}
	var listBody struct {
		Trips []interface{} `json:"trips"`
	}
	if err := json.NewDecoder(listRecorder.Body).Decode(&listBody); err != nil {
		t.Fatalf("decode member list response: %v", err)
	}
	if len(listBody.Trips) != 0 {
		t.Fatalf("expected removed member trip list to be empty, got %#v", listBody.Trips)
	}

	detailRecorder := httptest.NewRecorder()
	detailRequest := httptest.NewRequest(http.MethodGet, "/trips/"+tripID, nil)
	detailRequest.Header.Set("Authorization", "Bearer "+memberSession.AccessToken)
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(detailRecorder, detailRequest)
	if detailRecorder.Code != http.StatusForbidden {
		t.Fatalf("expected removed member detail status %d, got %d with body %s", http.StatusForbidden, detailRecorder.Code, detailRecorder.Body.String())
	}

	acceptRecorder := httptest.NewRecorder()
	acceptRequest := httptest.NewRequest(http.MethodPost, "/invites/"+inviteBody.Invite.Token+"/accept", nil)
	acceptRequest.Header.Set("Authorization", "Bearer "+memberSession.AccessToken)
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(acceptRecorder, acceptRequest)
	if acceptRecorder.Code != http.StatusOK {
		t.Fatalf("expected re-accept status %d, got %d with body %s", http.StatusOK, acceptRecorder.Code, acceptRecorder.Body.String())
	}
	var acceptBody struct {
		Role            string `json:"role"`
		AlreadyAccepted bool   `json:"alreadyAccepted"`
	}
	if err := json.NewDecoder(acceptRecorder.Body).Decode(&acceptBody); err != nil {
		t.Fatalf("decode re-accept response: %v", err)
	}
	if acceptBody.Role != "member" || acceptBody.AlreadyAccepted || len(backend.participants[tripID]) != 2 {
		t.Fatalf("expected removed member to rejoin as a new member, got body=%#v participants=%#v", acceptBody, backend.participants[tripID])
	}
}

func TestRemoveTripParticipantErrors(t *testing.T) {
	backend := newFakeAuthBackend()
	ownerToken := loginTestUser(t, backend)
	tripID := createTestTrip(t, backend, ownerToken)
	memberToken := loginTestUserWithSubject(t, backend, "apple-2", "지영")
	memberParticipantID := testUUID(2002)
	backend.participants[tripID] = append(backend.participants[tripID], tripdomain.Participant{
		ID:          memberParticipantID,
		TripID:      tripID,
		UserID:      "user-2",
		Role:        tripdomain.RoleMember,
		DisplayName: "지영",
		JoinedAt:    time.Date(2026, 6, 22, 9, 0, 0, 0, time.UTC),
	})
	otherTripID := createTestTrip(t, backend, ownerToken)
	wrongTripParticipantID := testUUID(2003)
	backend.participants[otherTripID] = append(backend.participants[otherTripID], tripdomain.Participant{
		ID:          wrongTripParticipantID,
		TripID:      otherTripID,
		UserID:      "user-2",
		Role:        tripdomain.RoleMember,
		DisplayName: "지영",
		JoinedAt:    time.Date(2026, 6, 23, 9, 0, 0, 0, time.UTC),
	})
	ownerParticipantID := backend.participants[tripID][0].ID

	cases := []struct {
		name       string
		path       string
		token      string
		expectCode int
		expectErr  string
	}{
		{name: "auth required", path: "/trips/" + tripID + "/participants/" + memberParticipantID, expectCode: http.StatusUnauthorized, expectErr: "UNAUTHORIZED"},
		{name: "invalid trip id", path: "/trips/not-a-uuid/participants/" + memberParticipantID, token: ownerToken, expectCode: http.StatusBadRequest, expectErr: "VALIDATION_ERROR"},
		{name: "invalid participant id", path: "/trips/" + tripID + "/participants/not-a-uuid", token: ownerToken, expectCode: http.StatusBadRequest, expectErr: "VALIDATION_ERROR"},
		{name: "missing trip", path: "/trips/00000000-0000-0000-0000-000000000404/participants/" + memberParticipantID, token: ownerToken, expectCode: http.StatusNotFound, expectErr: "NOT_FOUND"},
		{name: "member forbidden", path: "/trips/" + tripID + "/participants/" + memberParticipantID, token: memberToken, expectCode: http.StatusForbidden, expectErr: "FORBIDDEN"},
		{name: "owner target not removable", path: "/trips/" + tripID + "/participants/" + ownerParticipantID, token: ownerToken, expectCode: http.StatusNotFound, expectErr: "NOT_FOUND"},
		{name: "missing participant", path: "/trips/" + tripID + "/participants/00000000-0000-0000-0000-000000000999", token: ownerToken, expectCode: http.StatusNotFound, expectErr: "NOT_FOUND"},
		{name: "wrong trip participant", path: "/trips/" + tripID + "/participants/" + wrongTripParticipantID, token: ownerToken, expectCode: http.StatusNotFound, expectErr: "NOT_FOUND"},
	}

	for _, tt := range cases {
		t.Run(tt.name, func(t *testing.T) {
			recorder := httptest.NewRecorder()
			request := httptest.NewRequest(http.MethodDelete, tt.path, nil)
			if tt.token != "" {
				request.Header.Set("Authorization", "Bearer "+tt.token)
			}
			NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(recorder, request)
			if recorder.Code != tt.expectCode {
				t.Fatalf("expected status %d, got %d with body %s", tt.expectCode, recorder.Code, recorder.Body.String())
			}
			var body struct {
				Error struct {
					Code string `json:"code"`
				} `json:"error"`
			}
			if err := json.NewDecoder(recorder.Body).Decode(&body); err != nil {
				t.Fatalf("decode error response: %v", err)
			}
			if body.Error.Code != tt.expectErr {
				t.Fatalf("expected error %q, got %q", tt.expectErr, body.Error.Code)
			}
		})
	}
	if len(backend.participants[tripID]) != 2 {
		t.Fatalf("expected failed removals not to mutate participants, got %#v", backend.participants[tripID])
	}
}

func TestGetDayScheduleItemsHandlerReturnsEmpty(t *testing.T) {
	backend := newFakeAuthBackend()
	accessToken := loginTestUser(t, backend)
	tripID := createTestTrip(t, backend, accessToken)

	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodGet, "/trips/"+tripID+"/days/2026-07-10/schedule-items", nil)
	request.Header.Set("Authorization", "Bearer "+accessToken)

	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(recorder, request)

	if recorder.Code != http.StatusOK {
		t.Fatalf("expected status %d, got %d with body %s", http.StatusOK, recorder.Code, recorder.Body.String())
	}

	var body struct {
		Day struct {
			Date     string `json:"date"`
			DayOrder int    `json:"dayOrder"`
		} `json:"day"`
		Items []interface{} `json:"scheduleItems"`
	}
	if err := json.NewDecoder(recorder.Body).Decode(&body); err != nil {
		t.Fatalf("decode response: %v", err)
	}
	if body.Day.Date != "2026-07-10" || body.Day.DayOrder != 1 {
		t.Fatalf("unexpected day metadata: %#v", body.Day)
	}
	if len(body.Items) != 0 {
		t.Fatalf("expected empty schedule items, got %#v", body.Items)
	}
}

func TestGetDayScheduleItemsHandlerReturnsItems(t *testing.T) {
	backend := newFakeAuthBackend()
	accessToken := loginTestUser(t, backend)
	tripID := createTestTrip(t, backend, accessToken)
	backend.dayScheduleItems[tripID+":2026-07-11"] = []tripdomain.ScheduleItem{
		{
			ID:        "item-1",
			ItemOrder: 1,
			Version:   7,
			Place: tripdomain.TripPlaceSummary{
				ID:        "place-1",
				Name:      "우메다 공중정원",
				PlaceType: "sights",
				Address:   "Umeda",
			},
		},
	}

	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodGet, "/trips/"+tripID+"/days/2026-07-11/schedule-items", nil)
	request.Header.Set("Authorization", "Bearer "+accessToken)

	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(recorder, request)

	if recorder.Code != http.StatusOK {
		t.Fatalf("expected status %d, got %d with body %s", http.StatusOK, recorder.Code, recorder.Body.String())
	}

	var body struct {
		Day struct {
			Date     string `json:"date"`
			DayOrder int    `json:"dayOrder"`
		} `json:"day"`
		Items []struct {
			ID        string `json:"id"`
			ItemOrder int    `json:"itemOrder"`
			Version   int    `json:"version"`
			Place     struct {
				ID        string `json:"id"`
				Name      string `json:"name"`
				PlaceType string `json:"placeType"`
				Address   string `json:"address"`
			} `json:"place"`
		} `json:"scheduleItems"`
	}
	if err := json.NewDecoder(recorder.Body).Decode(&body); err != nil {
		t.Fatalf("decode response: %v", err)
	}
	if body.Day.Date != "2026-07-11" || body.Day.DayOrder != 2 {
		t.Fatalf("unexpected day metadata: %#v", body.Day)
	}
	if len(body.Items) != 1 || body.Items[0].ItemOrder != 1 || body.Items[0].Version != 7 || body.Items[0].Place.Name != "우메다 공중정원" || body.Items[0].Place.PlaceType != "sights" || body.Items[0].Place.Address != "Umeda" {
		t.Fatalf("unexpected schedule items: %#v", body.Items)
	}
}

func TestSetClearDayLodgingPlaceHandler(t *testing.T) {
	backend := newFakeAuthBackend()
	accessToken := loginTestUser(t, backend)
	tripID := createTestTrip(t, backend, accessToken)
	first := createTestScheduleItem(t, backend, accessToken, tripID, "2026-07-11", `{"name":"호텔 니코 오사카","address":"Nishi-Shinsaibashi","placeType":"lodging"}`)
	second := createTestScheduleItem(t, backend, accessToken, tripID, "2026-07-11", `{"name":"도톤보리","address":"Dotonbori","placeType":"food"}`)

	setRecorder := httptest.NewRecorder()
	setRequest := httptest.NewRequest(http.MethodPut, "/trips/"+tripID+"/days/2026-07-11/lodging-place", bytes.NewReader([]byte(fmt.Sprintf(`{"tripPlaceId":%q}`, first.PlaceID))))
	setRequest.Header.Set("Content-Type", "application/json")
	setRequest.Header.Set("Authorization", "Bearer "+accessToken)
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(setRecorder, setRequest)
	if setRecorder.Code != http.StatusOK {
		t.Fatalf("expected set status %d, got %d with body %s", http.StatusOK, setRecorder.Code, setRecorder.Body.String())
	}
	var setBody map[string]interface{}
	if err := json.NewDecoder(setRecorder.Body).Decode(&setBody); err != nil {
		t.Fatalf("decode set response: %v", err)
	}
	if _, ok := setBody["items"]; ok {
		t.Fatalf("set response must not include full schedule items: %#v", setBody)
	}
	setDay := setBody["day"].(map[string]interface{})
	setLodging := setBody["lodgingPlace"].(map[string]interface{})
	if setDay["date"] != "2026-07-11" || setDay["dayOrder"] != float64(2) || setLodging["id"] != first.PlaceID || setLodging["name"] != "호텔 니코 오사카" {
		t.Fatalf("unexpected set response: %#v", setBody)
	}

	getRecorder := httptest.NewRecorder()
	getRequest := httptest.NewRequest(http.MethodGet, "/trips/"+tripID+"/days/2026-07-11/schedule-items", nil)
	getRequest.Header.Set("Authorization", "Bearer "+accessToken)
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(getRecorder, getRequest)
	if getRecorder.Code != http.StatusOK {
		t.Fatalf("expected get status %d, got %d with body %s", http.StatusOK, getRecorder.Code, getRecorder.Body.String())
	}
	var getBody struct {
		Day struct {
			LodgingPlace *struct {
				ID string `json:"id"`
			} `json:"lodgingPlace"`
		} `json:"day"`
		Items []struct {
			Place struct {
				ID string `json:"id"`
			} `json:"place"`
			IsLodging bool `json:"isLodging"`
		} `json:"scheduleItems"`
	}
	if err := json.NewDecoder(getRecorder.Body).Decode(&getBody); err != nil {
		t.Fatalf("decode get response: %v", err)
	}
	if getBody.Day.LodgingPlace == nil || getBody.Day.LodgingPlace.ID != first.PlaceID {
		t.Fatalf("expected day lodging summary, got %#v", getBody.Day.LodgingPlace)
	}
	if len(getBody.Items) != 2 || !getBody.Items[0].IsLodging || getBody.Items[1].IsLodging {
		t.Fatalf("expected only first row to be lodging, got %#v", getBody.Items)
	}

	replaceRecorder := httptest.NewRecorder()
	replaceRequest := httptest.NewRequest(http.MethodPut, "/trips/"+tripID+"/days/2026-07-11/lodging-place", bytes.NewReader([]byte(fmt.Sprintf(`{"tripPlaceId":%q}`, second.PlaceID))))
	replaceRequest.Header.Set("Content-Type", "application/json")
	replaceRequest.Header.Set("Authorization", "Bearer "+accessToken)
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(replaceRecorder, replaceRequest)
	if replaceRecorder.Code != http.StatusOK {
		t.Fatalf("expected replace status %d, got %d with body %s", http.StatusOK, replaceRecorder.Code, replaceRecorder.Body.String())
	}

	clearRecorder := httptest.NewRecorder()
	clearRequest := httptest.NewRequest(http.MethodDelete, "/trips/"+tripID+"/days/2026-07-11/lodging-place", nil)
	clearRequest.Header.Set("Authorization", "Bearer "+accessToken)
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(clearRecorder, clearRequest)
	if clearRecorder.Code != http.StatusNoContent {
		t.Fatalf("expected clear status %d, got %d with body %s", http.StatusNoContent, clearRecorder.Code, clearRecorder.Body.String())
	}

	clearedRecorder := httptest.NewRecorder()
	clearedRequest := httptest.NewRequest(http.MethodGet, "/trips/"+tripID+"/days/2026-07-11/schedule-items", nil)
	clearedRequest.Header.Set("Authorization", "Bearer "+accessToken)
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(clearedRecorder, clearedRequest)
	if clearedRecorder.Code != http.StatusOK {
		t.Fatalf("expected cleared get status %d, got %d with body %s", http.StatusOK, clearedRecorder.Code, clearedRecorder.Body.String())
	}
	var clearedBody struct {
		Day struct {
			LodgingPlace *struct{} `json:"lodgingPlace"`
		} `json:"day"`
		Items []struct {
			IsLodging bool `json:"isLodging"`
		} `json:"scheduleItems"`
	}
	if err := json.NewDecoder(clearedRecorder.Body).Decode(&clearedBody); err != nil {
		t.Fatalf("decode cleared get response: %v", err)
	}
	if clearedBody.Day.LodgingPlace != nil || clearedBody.Items[0].IsLodging || clearedBody.Items[1].IsLodging {
		t.Fatalf("expected clear to remove lodging state, got %#v", clearedBody)
	}
}

func TestListTripPlacesAndCreateManualDayLodgingPlaceHandlers(t *testing.T) {
	backend := newFakeAuthBackend()
	accessToken := loginTestUser(t, backend)
	tripID := createTestTrip(t, backend, accessToken)
	created := createTestScheduleItem(t, backend, accessToken, tripID, "2026-07-11", `{"name":"우메다","address":"Umeda","placeType":"sights"}`)

	listRecorder := httptest.NewRecorder()
	listRequest := httptest.NewRequest(http.MethodGet, "/trips/"+tripID+"/places", nil)
	listRequest.Header.Set("Authorization", "Bearer "+accessToken)
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(listRecorder, listRequest)
	if listRecorder.Code != http.StatusOK {
		t.Fatalf("expected list status %d, got %d with body %s", http.StatusOK, listRecorder.Code, listRecorder.Body.String())
	}
	var listBody struct {
		Places []struct {
			ID   string `json:"id"`
			Name string `json:"name"`
		} `json:"places"`
	}
	if err := json.NewDecoder(listRecorder.Body).Decode(&listBody); err != nil {
		t.Fatalf("decode list response: %v", err)
	}
	if len(listBody.Places) != 1 || listBody.Places[0].ID != created.PlaceID || listBody.Places[0].Name != "우메다" {
		t.Fatalf("expected existing trip place list, got %#v", listBody.Places)
	}

	createRecorder := httptest.NewRecorder()
	createRequest := httptest.NewRequest(http.MethodPost, "/trips/"+tripID+"/days/2026-07-12/lodging-place/manual", bytes.NewReader([]byte(`{"name":" 호텔 니코 오사카 ","address":" Nishi-Shinsaibashi "}`)))
	createRequest.Header.Set("Content-Type", "application/json")
	createRequest.Header.Set("Authorization", "Bearer "+accessToken)
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(createRecorder, createRequest)
	if createRecorder.Code != http.StatusCreated {
		t.Fatalf("expected create status %d, got %d with body %s", http.StatusCreated, createRecorder.Code, createRecorder.Body.String())
	}
	var createBody struct {
		Day struct {
			LodgingPlace *struct {
				ID string `json:"id"`
			} `json:"lodgingPlace"`
		} `json:"day"`
		LodgingPlace struct {
			ID        string `json:"id"`
			Name      string `json:"name"`
			Address   string `json:"address"`
			PlaceType string `json:"placeType"`
		} `json:"lodgingPlace"`
	}
	if err := json.NewDecoder(createRecorder.Body).Decode(&createBody); err != nil {
		t.Fatalf("decode create response: %v", err)
	}
	if createBody.Day.LodgingPlace == nil || createBody.Day.LodgingPlace.ID != createBody.LodgingPlace.ID || createBody.LodgingPlace.Name != "호텔 니코 오사카" || createBody.LodgingPlace.Address != "Nishi-Shinsaibashi" || createBody.LodgingPlace.PlaceType != "lodging" {
		t.Fatalf("expected manual lodging place set on day, got %#v", createBody)
	}
	if items := backend.dayScheduleItems[tripID+":"+"2026-07-12"]; len(items) != 0 {
		t.Fatalf("expected manual lodging registration not to create schedule items, got %#v", items)
	}
}

func TestCreateManualTripPlaceHandlerDoesNotMutateDay(t *testing.T) {
	backend := newFakeAuthBackend()
	accessToken := loginTestUser(t, backend)
	tripID := createTestTrip(t, backend, accessToken)

	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodPost, "/trips/"+tripID+"/places", bytes.NewReader([]byte(`{"name":" 주식회사비플랜트 ","address":" 서울특별시 마포구 월드컵로 14길 108, 지층 ","placeType":"food"}`)))
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("Authorization", "Bearer "+accessToken)
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(recorder, request)

	if recorder.Code != http.StatusCreated {
		t.Fatalf("expected create status %d, got %d with body %s", http.StatusCreated, recorder.Code, recorder.Body.String())
	}
	var body struct {
		Place struct {
			ID        string `json:"id"`
			Name      string `json:"name"`
			Address   string `json:"address"`
			PlaceType string `json:"placeType"`
		} `json:"place"`
	}
	if err := json.NewDecoder(recorder.Body).Decode(&body); err != nil {
		t.Fatalf("decode response: %v", err)
	}
	if body.Place.ID == "" || body.Place.Name != "주식회사비플랜트" || body.Place.PlaceType != "food" {
		t.Fatalf("unexpected manual trip place response: %#v", body.Place)
	}
	if len(backend.dayLodgingPlaces) != 0 {
		t.Fatalf("manual trip place must not set day lodging: %#v", backend.dayLodgingPlaces)
	}
	if len(backend.dayScheduleItems) != 0 {
		t.Fatalf("manual trip place must not create schedule items: %#v", backend.dayScheduleItems)
	}
}

func TestCreateGoogleDayLodgingPlaceHandler(t *testing.T) {
	backend := newFakeAuthBackend()
	accessToken := loginTestUser(t, backend)
	tripID := createTestTrip(t, backend, accessToken)
	provider := &fakePlaceProvider{details: placedomain.GooglePlaceDetails{
		GooglePlaceID:    "google-hotel-1",
		DisplayName:      "호텔 니코 오사카",
		FormattedAddress: "Nishi-Shinsaibashi",
		Latitude:         34.6721,
		Longitude:        135.5019,
		PrimaryType:      "lodging",
		Types:            []string{"lodging", "point_of_interest"},
	}}

	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodPost, "/trips/"+tripID+"/days/2026-07-12/lodging-place/google", bytes.NewReader([]byte(`{"googlePlaceId":" google-hotel-1 "}`)))
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("Authorization", "Bearer "+accessToken)

	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true, PlaceProvider: provider}).ServeHTTP(recorder, request)

	if recorder.Code != http.StatusCreated {
		t.Fatalf("expected status %d, got %d with body %s", http.StatusCreated, recorder.Code, recorder.Body.String())
	}
	if !provider.detailsCalled || provider.detailsInput.GooglePlaceID != "google-hotel-1" {
		t.Fatalf("expected provider details call for trimmed google id, got called=%v input=%#v", provider.detailsCalled, provider.detailsInput)
	}
	var body struct {
		Day struct {
			Date         string `json:"date"`
			LodgingPlace *struct {
				ID string `json:"id"`
			} `json:"lodgingPlace"`
		} `json:"day"`
		LodgingPlace struct {
			ID            string `json:"id"`
			Name          string `json:"name"`
			Address       string `json:"address"`
			PlaceType     string `json:"placeType"`
			RoutablePlace *struct {
				Provider      string  `json:"provider"`
				GooglePlaceID string  `json:"googlePlaceId"`
				Latitude      float64 `json:"latitude"`
				Longitude     float64 `json:"longitude"`
			} `json:"routablePlace"`
		} `json:"lodgingPlace"`
	}
	if err := json.NewDecoder(recorder.Body).Decode(&body); err != nil {
		t.Fatalf("decode response: %v", err)
	}
	if body.Day.Date != "2026-07-12" || body.Day.LodgingPlace == nil || body.Day.LodgingPlace.ID != body.LodgingPlace.ID {
		t.Fatalf("expected lodging place set on day, got %#v", body)
	}
	if body.LodgingPlace.Name != "호텔 니코 오사카" || body.LodgingPlace.PlaceType != "lodging" || body.LodgingPlace.RoutablePlace == nil || body.LodgingPlace.RoutablePlace.GooglePlaceID != "google-hotel-1" {
		t.Fatalf("expected Google-backed lodging place in response, got %#v", body.LodgingPlace)
	}
	if items := backend.dayScheduleItems[tripID+":"+"2026-07-12"]; len(items) != 0 {
		t.Fatalf("expected Google lodging registration not to create schedule items, got %#v", items)
	}

	provider.detailsCalled = false
	reuseRecorder := httptest.NewRecorder()
	reuseRequest := httptest.NewRequest(http.MethodPost, "/trips/"+tripID+"/days/2026-07-11/lodging-place/google", bytes.NewReader([]byte(`{"googlePlaceId":"google-hotel-1"}`)))
	reuseRequest.Header.Set("Content-Type", "application/json")
	reuseRequest.Header.Set("Authorization", "Bearer "+accessToken)

	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true, PlaceProvider: provider}).ServeHTTP(reuseRecorder, reuseRequest)

	if reuseRecorder.Code != http.StatusCreated {
		t.Fatalf("expected reuse status %d, got %d with body %s", http.StatusCreated, reuseRecorder.Code, reuseRecorder.Body.String())
	}
	if provider.detailsCalled {
		t.Fatal("expected existing Google-backed trip place to be reused without provider refresh")
	}
	if len(backend.tripPlaces) != 1 {
		t.Fatalf("expected one trip place reused across days, got %#v", backend.tripPlaces)
	}
}

func TestSetDayLodgingPlaceValidationNotFoundAndForbidden(t *testing.T) {
	backend := newFakeAuthBackend()
	ownerToken := loginTestUser(t, backend)
	tripID := createTestTrip(t, backend, ownerToken)
	created := createTestScheduleItem(t, backend, ownerToken, tripID, "2026-07-11", `{"name":"호텔","address":"Address","placeType":"lodging"}`)
	nonParticipantToken := loginTestUserWithSubject(t, backend, "apple-2", "지영")
	otherOwnerToken := loginTestUserWithSubject(t, backend, "apple-3", "현우")
	otherTripID := createTestTrip(t, backend, otherOwnerToken)
	otherPlace := createTestScheduleItem(t, backend, otherOwnerToken, otherTripID, "2026-07-11", `{"name":"다른 호텔","address":"Other","placeType":"lodging"}`)

	tests := []struct {
		name       string
		path       string
		token      string
		body       string
		expectCode int
		expectErr  string
	}{
		{name: "missing tripPlaceId", path: "/trips/" + tripID + "/days/2026-07-11/lodging-place", token: ownerToken, body: `{}`, expectCode: http.StatusBadRequest, expectErr: "VALIDATION_ERROR"},
		{name: "unknown field", path: "/trips/" + tripID + "/days/2026-07-11/lodging-place", token: ownerToken, body: `{"tripPlaceId":"` + created.PlaceID + `","memo":"x"}`, expectCode: http.StatusBadRequest, expectErr: "VALIDATION_ERROR"},
		{name: "invalid trip id", path: "/trips/not-a-uuid/days/2026-07-11/lodging-place", token: ownerToken, body: `{"tripPlaceId":"` + created.PlaceID + `"}`, expectCode: http.StatusBadRequest, expectErr: "VALIDATION_ERROR"},
		{name: "missing trip", path: "/trips/00000000-0000-0000-0000-000000000404/days/2026-07-11/lodging-place", token: ownerToken, body: `{"tripPlaceId":"` + created.PlaceID + `"}`, expectCode: http.StatusNotFound, expectErr: "NOT_FOUND"},
		{name: "out of range", path: "/trips/" + tripID + "/days/2026-07-14/lodging-place", token: ownerToken, body: `{"tripPlaceId":"` + created.PlaceID + `"}`, expectCode: http.StatusNotFound, expectErr: "NOT_FOUND"},
		{name: "forbidden", path: "/trips/" + tripID + "/days/2026-07-11/lodging-place", token: nonParticipantToken, body: `{"tripPlaceId":"` + created.PlaceID + `"}`, expectCode: http.StatusForbidden, expectErr: "FORBIDDEN"},
		{name: "cross trip place", path: "/trips/" + tripID + "/days/2026-07-11/lodging-place", token: ownerToken, body: `{"tripPlaceId":"` + otherPlace.PlaceID + `"}`, expectCode: http.StatusNotFound, expectErr: "NOT_FOUND"},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			recorder := httptest.NewRecorder()
			request := httptest.NewRequest(http.MethodPut, tt.path, bytes.NewReader([]byte(tt.body)))
			request.Header.Set("Content-Type", "application/json")
			request.Header.Set("Authorization", "Bearer "+tt.token)
			NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(recorder, request)
			if recorder.Code != tt.expectCode {
				t.Fatalf("expected status %d, got %d with body %s", tt.expectCode, recorder.Code, recorder.Body.String())
			}
			var body struct {
				Error struct {
					Code string `json:"code"`
				} `json:"error"`
			}
			if err := json.NewDecoder(recorder.Body).Decode(&body); err != nil {
				t.Fatalf("decode response: %v", err)
			}
			if body.Error.Code != tt.expectErr {
				t.Fatalf("expected error %q, got %q", tt.expectErr, body.Error.Code)
			}
		})
	}
}

func TestSetDayLodgingPlaceRequiresAuth(t *testing.T) {
	backend := newFakeAuthBackend()
	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodPut, "/trips/00000000-0000-0000-0000-000000000001/days/2026-07-11/lodging-place", bytes.NewReader([]byte(`{"tripPlaceId":"00000000-0000-0000-0000-000000008001"}`)))
	request.Header.Set("Content-Type", "application/json")
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(recorder, request)
	if recorder.Code != http.StatusUnauthorized {
		t.Fatalf("expected status %d, got %d with body %s", http.StatusUnauthorized, recorder.Code, recorder.Body.String())
	}
}

func TestClearDayLodgingPlaceRequiresAuthAndHandlesEmpty(t *testing.T) {
	backend := newFakeAuthBackend()
	unauthRecorder := httptest.NewRecorder()
	unauthRequest := httptest.NewRequest(http.MethodDelete, "/trips/00000000-0000-0000-0000-000000000001/days/2026-07-11/lodging-place", nil)
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(unauthRecorder, unauthRequest)
	if unauthRecorder.Code != http.StatusUnauthorized {
		t.Fatalf("expected unauthorized status %d, got %d with body %s", http.StatusUnauthorized, unauthRecorder.Code, unauthRecorder.Body.String())
	}

	accessToken := loginTestUser(t, backend)
	tripID := createTestTrip(t, backend, accessToken)
	clearRecorder := httptest.NewRecorder()
	clearRequest := httptest.NewRequest(http.MethodDelete, "/trips/"+tripID+"/days/2026-07-11/lodging-place", nil)
	clearRequest.Header.Set("Authorization", "Bearer "+accessToken)
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(clearRecorder, clearRequest)
	if clearRecorder.Code != http.StatusNoContent {
		t.Fatalf("expected empty clear status %d, got %d with body %s", http.StatusNoContent, clearRecorder.Code, clearRecorder.Body.String())
	}
}

func TestGetDayScheduleItemsRequiresAuth(t *testing.T) {
	backend := newFakeAuthBackend()
	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodGet, "/trips/00000000-0000-0000-0000-000000000001/days/2026-07-10/schedule-items", nil)

	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(recorder, request)

	if recorder.Code != http.StatusUnauthorized {
		t.Fatalf("expected status %d, got %d with body %s", http.StatusUnauthorized, recorder.Code, recorder.Body.String())
	}
}

func TestGetDayScheduleItemsValidation(t *testing.T) {
	backend := newFakeAuthBackend()
	accessToken := loginTestUser(t, backend)

	tests := []string{
		"/trips/not-a-uuid/days/2026-07-10/schedule-items",
		"/trips/00000000-0000-0000-0000-000000000001/days/not-a-date/schedule-items",
	}
	for _, path := range tests {
		t.Run(path, func(t *testing.T) {
			recorder := httptest.NewRecorder()
			request := httptest.NewRequest(http.MethodGet, path, nil)
			request.Header.Set("Authorization", "Bearer "+accessToken)

			NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(recorder, request)

			if recorder.Code != http.StatusBadRequest {
				t.Fatalf("expected status %d, got %d with body %s", http.StatusBadRequest, recorder.Code, recorder.Body.String())
			}
			var body struct {
				Error struct {
					Code string `json:"code"`
				} `json:"error"`
			}
			if err := json.NewDecoder(recorder.Body).Decode(&body); err != nil {
				t.Fatalf("decode response: %v", err)
			}
			if body.Error.Code != "VALIDATION_ERROR" {
				t.Fatalf("expected VALIDATION_ERROR, got %q", body.Error.Code)
			}
		})
	}
}

func TestGetDayScheduleItemsNotFoundAndForbidden(t *testing.T) {
	backend := newFakeAuthBackend()
	ownerToken := loginTestUser(t, backend)
	tripID := createTestTrip(t, backend, ownerToken)
	nonParticipantToken := loginTestUserWithSubject(t, backend, "apple-2", "지영")

	tests := []struct {
		name       string
		path       string
		token      string
		expectCode int
	}{
		{name: "missing trip", path: "/trips/00000000-0000-0000-0000-000000000404/days/2026-07-10/schedule-items", token: ownerToken, expectCode: http.StatusNotFound},
		{name: "out of range", path: "/trips/" + tripID + "/days/2026-07-14/schedule-items", token: ownerToken, expectCode: http.StatusNotFound},
		{name: "forbidden", path: "/trips/" + tripID + "/days/2026-07-10/schedule-items", token: nonParticipantToken, expectCode: http.StatusForbidden},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			recorder := httptest.NewRecorder()
			request := httptest.NewRequest(http.MethodGet, tt.path, nil)
			request.Header.Set("Authorization", "Bearer "+tt.token)

			NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(recorder, request)

			if recorder.Code != tt.expectCode {
				t.Fatalf("expected status %d, got %d with body %s", tt.expectCode, recorder.Code, recorder.Body.String())
			}
		})
	}
}

func TestCreateManualScheduleItemHandlerDisabled(t *testing.T) {
	backend := newFakeAuthBackend()
	accessToken := loginTestUser(t, backend)
	tripID := createTestTrip(t, backend, accessToken)

	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodPost, "/trips/"+tripID+"/days/2026-07-11/schedule-items/manual", bytes.NewReader([]byte(`{
		"name":"우메다 공중정원",
		"address":"Umeda",
		"placeType":"sights"
	}`)))
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("Authorization", "Bearer "+accessToken)

	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(recorder, request)

	if recorder.Code != http.StatusGone {
		t.Fatalf("expected status %d, got %d with body %s", http.StatusGone, recorder.Code, recorder.Body.String())
	}
	var body struct {
		Error struct {
			Code string `json:"code"`
		} `json:"error"`
	}
	if err := json.NewDecoder(recorder.Body).Decode(&body); err != nil {
		t.Fatalf("decode response: %v", err)
	}
	if body.Error.Code != "MANUAL_PLACE_CREATION_DISABLED" {
		t.Fatalf("expected MANUAL_PLACE_CREATION_DISABLED, got %q", body.Error.Code)
	}
}

func TestCreateManualScheduleItemRequiresAuth(t *testing.T) {
	backend := newFakeAuthBackend()
	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodPost, "/trips/00000000-0000-0000-0000-000000000001/days/2026-07-10/schedule-items/manual", bytes.NewReader([]byte(`{
		"name":"우메다",
		"address":"Umeda",
		"placeType":"sights"
	}`)))
	request.Header.Set("Content-Type", "application/json")

	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(recorder, request)

	if recorder.Code != http.StatusUnauthorized {
		t.Fatalf("expected status %d, got %d with body %s", http.StatusUnauthorized, recorder.Code, recorder.Body.String())
	}
}

func TestCreateTripExpenseHandlerCreatesTripLevelExpense(t *testing.T) {
	backend := newFakeAuthBackend()
	ownerToken := loginTestUser(t, backend)
	tripID := createTestTrip(t, backend, ownerToken)
	payerID := backend.participants[tripID][0].ID

	requestBody := []byte(fmt.Sprintf(`{
		"title":" 항공권 ",
		"expenseDate":"2026-06-12",
		"tripDayId":null,
		"scheduleItemId":null,
		"amountMinor":650000,
		"currency":"USD",
		"expenseCategory":"transport",
		"payerParticipantId":%q,
		"splitPolicy":"equal",
		"participantIds":[%q],
		"memo":" 사전 결제 "
	}`, payerID, payerID))
	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodPost, "/trips/"+tripID+"/expenses", bytes.NewReader(requestBody))
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("Authorization", "Bearer "+ownerToken)

	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(recorder, request)

	if recorder.Code != http.StatusCreated {
		t.Fatalf("expected status %d, got %d with body %s", http.StatusCreated, recorder.Code, recorder.Body.String())
	}
	var createBody struct {
		Expense struct {
			TripID              string  `json:"tripId"`
			AnchorType          string  `json:"anchorType"`
			TripDayID           *string `json:"tripDayId"`
			Title               *string `json:"title"`
			DisplayTitle        string  `json:"displayTitle"`
			ExpenseDate         string  `json:"expenseDate"`
			AmountMinor         int64   `json:"amountMinor"`
			Currency            string  `json:"currency"`
			ExpenseCategory     string  `json:"expenseCategory"`
			Memo                *string `json:"memo"`
			IncludeInSettlement *bool   `json:"includeInSettlement"`
		} `json:"expense"`
	}
	if err := json.NewDecoder(recorder.Body).Decode(&createBody); err != nil {
		t.Fatalf("decode create response: %v", err)
	}
	if createBody.Expense.TripID != tripID || createBody.Expense.AnchorType != "trip" || createBody.Expense.TripDayID != nil {
		t.Fatalf("unexpected trip-level create response: %#v", createBody.Expense)
	}
	if createBody.Expense.Title == nil || *createBody.Expense.Title != "항공권" || createBody.Expense.DisplayTitle != "항공권" || createBody.Expense.ExpenseDate != "2026-06-12" || createBody.Expense.AmountMinor != 650000 || createBody.Expense.Currency != "USD" || createBody.Expense.ExpenseCategory != "transport" || createBody.Expense.Memo == nil || *createBody.Expense.Memo != "사전 결제" || createBody.Expense.IncludeInSettlement == nil || !*createBody.Expense.IncludeInSettlement {
		t.Fatalf("unexpected create response fields: %#v", createBody.Expense)
	}

	listRecorder := httptest.NewRecorder()
	listRequest := httptest.NewRequest(http.MethodGet, "/trips/"+tripID+"/expenses?q=+%EB%9D%BC%EB%A9%98+", nil)
	listRequest.Header.Set("Authorization", "Bearer "+ownerToken)
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(listRecorder, listRequest)
	if listRecorder.Code != http.StatusOK {
		t.Fatalf("expected list status %d, got %d with body %s", http.StatusOK, listRecorder.Code, listRecorder.Body.String())
	}
	var listBody struct {
		TripExpenses []struct {
			AnchorType          string  `json:"anchorType"`
			Title               *string `json:"title"`
			DisplayTitle        string  `json:"displayTitle"`
			Currency            string  `json:"currency"`
			ExpenseCategory     string  `json:"expenseCategory"`
			IncludeInSettlement *bool   `json:"includeInSettlement"`
		} `json:"tripExpenses"`
		Days []interface{} `json:"days"`
	}
	if err := json.NewDecoder(listRecorder.Body).Decode(&listBody); err != nil {
		t.Fatalf("decode list response: %v", err)
	}
	if len(listBody.TripExpenses) != 1 || listBody.TripExpenses[0].AnchorType != "trip" || listBody.TripExpenses[0].Title != nil || listBody.TripExpenses[0].DisplayTitle != "항공권" || listBody.TripExpenses[0].Currency != "USD" || listBody.TripExpenses[0].ExpenseCategory != "transport" || listBody.TripExpenses[0].IncludeInSettlement == nil || !*listBody.TripExpenses[0].IncludeInSettlement || len(listBody.Days) != 0 {
		t.Fatalf("unexpected list response: %#v", listBody)
	}
	if backend.listTripExpensesQ != "라멘" {
		t.Fatalf("expected handler to forward trimmed search query, got %q", backend.listTripExpensesQ)
	}
}

func TestGetUpdateDeleteTripExpenseHandlers(t *testing.T) {
	backend := newFakeAuthBackend()
	ownerToken := loginTestUser(t, backend)
	tripID := createTestTrip(t, backend, ownerToken)
	member := tripdomain.Participant{
		ID:          testUUID(2222),
		TripID:      tripID,
		UserID:      "user-2",
		Role:        tripdomain.RoleMember,
		DisplayName: "지영",
		JoinedAt:    time.Date(2026, 6, 22, 15, 0, 0, 0, time.UTC),
	}
	backend.participants[tripID] = append(backend.participants[tripID], member)
	ownerParticipantID := backend.participants[tripID][0].ID

	createBody := []byte(fmt.Sprintf(`{
		"title":"항공권",
		"expenseDate":"2026-06-12",
		"tripDayId":null,
		"scheduleItemId":null,
		"amountMinor":650000,
		"currency":"GBP",
		"expenseCategory":"transport",
		"payerParticipantId":%q,
		"splitPolicy":"equal",
		"participantIds":[%q,%q],
		"memo":"사전 결제",
		"includeInSettlement":false
	}`, ownerParticipantID, ownerParticipantID, member.ID))
	createRecorder := httptest.NewRecorder()
	createRequest := httptest.NewRequest(http.MethodPost, "/trips/"+tripID+"/expenses", bytes.NewReader(createBody))
	createRequest.Header.Set("Content-Type", "application/json")
	createRequest.Header.Set("Authorization", "Bearer "+ownerToken)
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(createRecorder, createRequest)
	if createRecorder.Code != http.StatusCreated {
		t.Fatalf("expected create trip expense status %d, got %d with body %s", http.StatusCreated, createRecorder.Code, createRecorder.Body.String())
	}
	var created struct {
		Expense struct {
			ID                  string `json:"id"`
			IncludeInSettlement *bool  `json:"includeInSettlement"`
		} `json:"expense"`
	}
	if err := json.NewDecoder(createRecorder.Body).Decode(&created); err != nil {
		t.Fatalf("decode create response: %v", err)
	}
	if created.Expense.IncludeInSettlement == nil || *created.Expense.IncludeInSettlement {
		t.Fatalf("expected created trip expense to be excluded from settlement, got %#v", created.Expense)
	}

	getRecorder := httptest.NewRecorder()
	getRequest := httptest.NewRequest(http.MethodGet, "/trips/"+tripID+"/expenses/"+created.Expense.ID, nil)
	getRequest.Header.Set("Authorization", "Bearer "+ownerToken)
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(getRecorder, getRequest)
	if getRecorder.Code != http.StatusOK {
		t.Fatalf("expected get trip expense status %d, got %d with body %s", http.StatusOK, getRecorder.Code, getRecorder.Body.String())
	}
	var got struct {
		Expense struct {
			ID                  string  `json:"id"`
			AnchorType          string  `json:"anchorType"`
			TripDayID           *string `json:"tripDayId"`
			DisplayTitle        string  `json:"displayTitle"`
			Currency            string  `json:"currency"`
			ExpenseCategory     string  `json:"expenseCategory"`
			Memo                *string `json:"memo"`
			IncludeInSettlement *bool   `json:"includeInSettlement"`
		} `json:"expense"`
	}
	if err := json.NewDecoder(getRecorder.Body).Decode(&got); err != nil {
		t.Fatalf("decode get response: %v", err)
	}
	if got.Expense.ID != created.Expense.ID || got.Expense.AnchorType != "trip" || got.Expense.TripDayID != nil || got.Expense.DisplayTitle != "항공권" || got.Expense.Currency != "GBP" || got.Expense.ExpenseCategory != "transport" || got.Expense.Memo == nil || *got.Expense.Memo != "사전 결제" || got.Expense.IncludeInSettlement == nil || *got.Expense.IncludeInSettlement {
		t.Fatalf("unexpected get trip expense response: %#v", got.Expense)
	}

	patchBody := []byte(fmt.Sprintf(`{
		"title":"숙소 예약금",
		"amountMinor":700000,
		"currency":"VND",
		"expenseCategory":"lodging",
		"payerParticipantId":%q,
		"splitPolicy":"manual",
		"splits":[{"participantId":%q,"amountMinor":350000},{"participantId":%q,"amountMinor":350000}],
		"memo":" 변경 ",
		"scheduleItemId":null,
		"includeInSettlement":true
	}`, member.ID, ownerParticipantID, member.ID))
	patchRecorder := httptest.NewRecorder()
	patchRequest := httptest.NewRequest(http.MethodPatch, "/trips/"+tripID+"/expenses/"+created.Expense.ID, bytes.NewReader(patchBody))
	patchRequest.Header.Set("Content-Type", "application/json")
	patchRequest.Header.Set("Authorization", "Bearer "+ownerToken)
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(patchRecorder, patchRequest)
	if patchRecorder.Code != http.StatusOK {
		t.Fatalf("expected patch trip expense status %d, got %d with body %s", http.StatusOK, patchRecorder.Code, patchRecorder.Body.String())
	}
	var patched struct {
		Expense struct {
			AnchorType      string  `json:"anchorType"`
			TripDayID       *string `json:"tripDayId"`
			ScheduleItemID  *string `json:"scheduleItemId"`
			Title           *string `json:"title"`
			DisplayTitle    string  `json:"displayTitle"`
			AmountMinor     int64   `json:"amountMinor"`
			Currency        string  `json:"currency"`
			ExpenseCategory string  `json:"expenseCategory"`
			Memo            *string `json:"memo"`
			Place           *struct {
				Name string `json:"name"`
			} `json:"place"`
			IncludeInSettlement *bool `json:"includeInSettlement"`
			Payer               struct {
				ParticipantID string `json:"participantId"`
			} `json:"payer"`
			Splits []struct {
				AmountMinor int64 `json:"amountMinor"`
			} `json:"splits"`
		} `json:"expense"`
	}
	if err := json.NewDecoder(patchRecorder.Body).Decode(&patched); err != nil {
		t.Fatalf("decode patch response: %v", err)
	}
	if patched.Expense.AnchorType != "trip" || patched.Expense.TripDayID != nil || patched.Expense.ScheduleItemID != nil || patched.Expense.Title == nil || *patched.Expense.Title != "숙소 예약금" || patched.Expense.DisplayTitle != "숙소 예약금" || patched.Expense.AmountMinor != 700000 || patched.Expense.Currency != "VND" || patched.Expense.ExpenseCategory != "lodging" || patched.Expense.Memo == nil || *patched.Expense.Memo != "변경" || patched.Expense.Place != nil || patched.Expense.IncludeInSettlement == nil || !*patched.Expense.IncludeInSettlement || patched.Expense.Payer.ParticipantID != member.ID || len(patched.Expense.Splits) != 2 || patched.Expense.Splits[0].AmountMinor != 350000 || patched.Expense.Splits[1].AmountMinor != 350000 {
		t.Fatalf("unexpected patch trip expense response: %#v", patched.Expense)
	}

	deleteRecorder := httptest.NewRecorder()
	deleteRequest := httptest.NewRequest(http.MethodDelete, "/trips/"+tripID+"/expenses/"+created.Expense.ID, nil)
	deleteRequest.Header.Set("Authorization", "Bearer "+ownerToken)
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(deleteRecorder, deleteRequest)
	if deleteRecorder.Code != http.StatusNoContent {
		t.Fatalf("expected delete trip expense status %d, got %d with body %s", http.StatusNoContent, deleteRecorder.Code, deleteRecorder.Body.String())
	}

	missingRecorder := httptest.NewRecorder()
	missingRequest := httptest.NewRequest(http.MethodGet, "/trips/"+tripID+"/expenses/"+created.Expense.ID, nil)
	missingRequest.Header.Set("Authorization", "Bearer "+ownerToken)
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(missingRecorder, missingRequest)
	if missingRecorder.Code != http.StatusNotFound {
		t.Fatalf("expected missing trip expense status %d, got %d with body %s", http.StatusNotFound, missingRecorder.Code, missingRecorder.Body.String())
	}
}

func TestCreateQuickExpenseHandler(t *testing.T) {
	backend := newFakeAuthBackend()
	ownerToken := loginTestUser(t, backend)
	tripID := createTestTrip(t, backend, ownerToken)
	item := createTestScheduleItem(t, backend, ownerToken, tripID, "2026-07-11", `{"name":"도톤보리","address":"Dotonbori","placeType":"food"}`)
	_ = loginTestUserWithSubject(t, backend, "apple-2", "지영")
	member := tripdomain.Participant{
		ID:          testUUID(2222),
		TripID:      tripID,
		UserID:      "user-2",
		Role:        tripdomain.RoleMember,
		DisplayName: "지영",
		JoinedAt:    time.Date(2026, 6, 22, 15, 0, 0, 0, time.UTC),
	}
	backend.participants[tripID] = append(backend.participants[tripID], member)
	payerID := backend.participants[tripID][0].ID

	requestBody := []byte(fmt.Sprintf(`{"scheduleItemId":%q,"amountMinor":1001,"currency":"USD","expenseCategory":"shopping","expenseKind":"public_fund","payerParticipantId":%q,"splitPolicy":"equal","participantIds":[%q],"includeInSettlement":false,"clientMutationId":"today-expense-001","memo":"현장 결제"}`, item.ID, payerID, member.ID))
	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodPost, "/trips/"+tripID+"/days/2026-07-11/expenses/quick", bytes.NewReader(requestBody))
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("Authorization", "Bearer "+ownerToken)

	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(recorder, request)

	if recorder.Code != http.StatusCreated {
		t.Fatalf("expected status %d, got %d with body %s", http.StatusCreated, recorder.Code, recorder.Body.String())
	}

	var body struct {
		Expense struct {
			TripID              string  `json:"tripId"`
			TripDayID           string  `json:"tripDayId"`
			ScheduleItemID      string  `json:"scheduleItemId"`
			DisplayTitle        string  `json:"displayTitle"`
			AmountMinor         int64   `json:"amountMinor"`
			Currency            string  `json:"currency"`
			ExpenseCategory     string  `json:"expenseCategory"`
			ExpenseKind         string  `json:"expenseKind"`
			SplitPolicy         string  `json:"splitPolicy"`
			IncludeInSettlement *bool   `json:"includeInSettlement"`
			ClientMutationID    *string `json:"clientMutationId"`
			Memo                *string `json:"memo"`
			Payer               struct {
				ParticipantID string `json:"participantId"`
				DisplayName   string `json:"displayName"`
				Source        string `json:"source"`
			} `json:"payer"`
			Place struct {
				TripPlaceID string `json:"tripPlaceId"`
				Name        string `json:"name"`
				Address     string `json:"address"`
				PlaceType   string `json:"placeType"`
				Source      string `json:"source"`
			} `json:"place"`
			Splits []struct {
				Participant struct {
					ParticipantID string `json:"participantId"`
					DisplayName   string `json:"displayName"`
					Source        string `json:"source"`
				} `json:"participant"`
				AmountMinor int64 `json:"amountMinor"`
			} `json:"splits"`
		} `json:"expense"`
	}
	if err := json.NewDecoder(recorder.Body).Decode(&body); err != nil {
		t.Fatalf("decode response: %v", err)
	}
	if body.Expense.TripID != tripID || body.Expense.TripDayID != "2026-07-11" || body.Expense.ScheduleItemID != item.ID || body.Expense.Place.TripPlaceID != item.PlaceID {
		t.Fatalf("unexpected linked expense ids: %#v", body.Expense)
	}
	if body.Expense.AmountMinor != 1001 || body.Expense.Currency != "USD" || body.Expense.ExpenseCategory != "shopping" || body.Expense.ExpenseKind != "public_fund" || body.Expense.SplitPolicy != "equal" || body.Expense.IncludeInSettlement == nil || *body.Expense.IncludeInSettlement || body.Expense.ClientMutationID == nil || *body.Expense.ClientMutationID != "today-expense-001" || body.Expense.Memo == nil || *body.Expense.Memo != "현장 결제" || body.Expense.Payer.ParticipantID != payerID || body.Expense.Payer.DisplayName != "민수" || body.Expense.Payer.Source != "live" {
		t.Fatalf("unexpected money/payer display: %#v", body.Expense)
	}
	if body.Expense.DisplayTitle != "도톤보리" || body.Expense.Place.Name != "도톤보리" || body.Expense.Place.Address != "Dotonbori" || body.Expense.Place.PlaceType != "food" || body.Expense.Place.Source != "live" {
		t.Fatalf("unexpected place display: %#v", body.Expense.Place)
	}
	if len(body.Expense.Splits) != 1 || body.Expense.Splits[0].Participant.ParticipantID != member.ID || body.Expense.Splits[0].Participant.DisplayName != "지영" || body.Expense.Splits[0].AmountMinor != 1001 {
		t.Fatalf("unexpected payer-excluded one-person split: %#v", body.Expense.Splits)
	}
}

func TestCreateQuickExpenseHandlerManualSplit(t *testing.T) {
	backend := newFakeAuthBackend()
	ownerToken := loginTestUser(t, backend)
	tripID := createTestTrip(t, backend, ownerToken)
	item := createTestScheduleItem(t, backend, ownerToken, tripID, "2026-07-11", `{"name":"도톤보리","address":"Dotonbori","placeType":"food"}`)
	member := tripdomain.Participant{
		ID:          testUUID(2222),
		TripID:      tripID,
		UserID:      "user-2",
		Role:        tripdomain.RoleMember,
		DisplayName: "지영",
		JoinedAt:    time.Date(2026, 6, 22, 15, 0, 0, 0, time.UTC),
	}
	backend.participants[tripID] = append(backend.participants[tripID], member)
	payerID := backend.participants[tripID][0].ID

	requestBody := []byte(fmt.Sprintf(`{"scheduleItemId":%q,"amountMinor":1000,"payerParticipantId":%q,"splitPolicy":"manual","splits":[{"participantId":%q,"amountMinor":300},{"participantId":%q,"amountMinor":700}]}`, item.ID, payerID, payerID, member.ID))
	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodPost, "/trips/"+tripID+"/days/2026-07-11/expenses/quick", bytes.NewReader(requestBody))
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("Authorization", "Bearer "+ownerToken)

	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(recorder, request)

	if recorder.Code != http.StatusCreated {
		t.Fatalf("expected status %d, got %d with body %s", http.StatusCreated, recorder.Code, recorder.Body.String())
	}
	var body struct {
		Expense struct {
			SplitPolicy string `json:"splitPolicy"`
			Splits      []struct {
				Participant struct {
					ParticipantID string `json:"participantId"`
				} `json:"participant"`
				AmountMinor int64 `json:"amountMinor"`
			} `json:"splits"`
		} `json:"expense"`
	}
	if err := json.NewDecoder(recorder.Body).Decode(&body); err != nil {
		t.Fatalf("decode response: %v", err)
	}
	if body.Expense.SplitPolicy != "manual" {
		t.Fatalf("expected manual split policy, got %#v", body.Expense)
	}
	if len(body.Expense.Splits) != 2 || body.Expense.Splits[0].Participant.ParticipantID != payerID || body.Expense.Splits[0].AmountMinor != 300 || body.Expense.Splits[1].Participant.ParticipantID != member.ID || body.Expense.Splits[1].AmountMinor != 700 {
		t.Fatalf("unexpected manual splits: %#v", body.Expense.Splits)
	}
}

func TestCreateQuickExpenseLinksRepeatedPlaceByScheduleItemOccurrence(t *testing.T) {
	backend := newFakeAuthBackend()
	ownerToken := loginTestUser(t, backend)
	tripID := createTestTrip(t, backend, ownerToken)
	provider := &fakePlaceProvider{details: placedomain.GooglePlaceDetails{
		GooglePlaceID:    "google-lodging-repeat",
		DisplayName:      "호텔 니코 오사카",
		FormattedAddress: "Nishi-Shinsaibashi",
		Latitude:         34.6721,
		Longitude:        135.4983,
		PrimaryType:      "lodging",
		Types:            []string{"lodging", "point_of_interest"},
	}}

	createGoogleItem := func(body string) createdScheduleItem {
		t.Helper()

		recorder := httptest.NewRecorder()
		request := httptest.NewRequest(http.MethodPost, "/trips/"+tripID+"/days/2026-07-11/places/google/schedule-items", bytes.NewReader([]byte(body)))
		request.Header.Set("Content-Type", "application/json")
		request.Header.Set("Authorization", "Bearer "+ownerToken)

		NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true, PlaceProvider: provider}).ServeHTTP(recorder, request)
		if recorder.Code != http.StatusCreated {
			t.Fatalf("expected create Google schedule item status %d, got %d with body %s", http.StatusCreated, recorder.Code, recorder.Body.String())
		}

		var response struct {
			Item struct {
				ID    string `json:"id"`
				Place struct {
					ID string `json:"id"`
				} `json:"place"`
			} `json:"scheduleItem"`
		}
		if err := json.NewDecoder(recorder.Body).Decode(&response); err != nil {
			t.Fatalf("decode create Google schedule item response: %v", err)
		}
		return createdScheduleItem{ID: response.Item.ID, PlaceID: response.Item.Place.ID}
	}

	first := createGoogleItem(`{"googlePlaceId":"google-lodging-repeat","duplicateConfirmed":false,"title":"숙소 방문"}`)
	second := createGoogleItem(`{"googlePlaceId":"google-lodging-repeat","duplicateConfirmed":true,"title":"숙소 재방문"}`)
	if first.ID == second.ID || first.PlaceID != second.PlaceID {
		t.Fatalf("expected two schedule item occurrences for one trip place, got first=%#v second=%#v", first, second)
	}

	payerID := backend.participants[tripID][0].ID
	requestBody := []byte(fmt.Sprintf(`{"scheduleItemId":%q,"amountMinor":4500,"payerParticipantId":%q,"splitPolicy":"equal","participantIds":[%q]}`, second.ID, payerID, payerID))
	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodPost, "/trips/"+tripID+"/days/2026-07-11/expenses/quick", bytes.NewReader(requestBody))
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("Authorization", "Bearer "+ownerToken)

	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true, PlaceProvider: provider}).ServeHTTP(recorder, request)

	if recorder.Code != http.StatusCreated {
		t.Fatalf("expected status %d, got %d with body %s", http.StatusCreated, recorder.Code, recorder.Body.String())
	}

	var body struct {
		Expense struct {
			ScheduleItemID string `json:"scheduleItemId"`
			Place          struct {
				TripPlaceID string `json:"tripPlaceId"`
				Name        string `json:"name"`
				Address     string `json:"address"`
				PlaceType   string `json:"placeType"`
				Source      string `json:"source"`
			} `json:"place"`
		} `json:"expense"`
	}
	if err := json.NewDecoder(recorder.Body).Decode(&body); err != nil {
		t.Fatalf("decode response: %v", err)
	}
	if body.Expense.ScheduleItemID != second.ID || body.Expense.ScheduleItemID == first.ID {
		t.Fatalf("expected expense to link to second occurrence %q, got %#v", second.ID, body.Expense)
	}
	if body.Expense.Place.TripPlaceID != second.PlaceID {
		t.Fatalf("expected derived shared trip place %q, got %#v", second.PlaceID, body.Expense)
	}
	if body.Expense.Place.Name != "호텔 니코 오사카" || body.Expense.Place.Address != "Nishi-Shinsaibashi" || body.Expense.Place.PlaceType != "lodging" || body.Expense.Place.Source != "live" {
		t.Fatalf("unexpected place display: %#v", body.Expense.Place)
	}
}

func TestGetUpdateDeleteExpenseHandlers(t *testing.T) {
	backend := newFakeAuthBackend()
	ownerToken := loginTestUser(t, backend)
	tripID := createTestTrip(t, backend, ownerToken)
	item := createTestScheduleItem(t, backend, ownerToken, tripID, "2026-07-11", `{"name":"도톤보리","address":"Dotonbori","placeType":"food"}`)
	_ = loginTestUserWithSubject(t, backend, "apple-2", "지영")
	member := tripdomain.Participant{
		ID:          testUUID(2222),
		TripID:      tripID,
		UserID:      "user-2",
		Role:        tripdomain.RoleMember,
		DisplayName: "지영",
		JoinedAt:    time.Date(2026, 6, 22, 15, 0, 0, 0, time.UTC),
	}
	backend.participants[tripID] = append(backend.participants[tripID], member)
	ownerParticipantID := backend.participants[tripID][0].ID

	createBody := []byte(fmt.Sprintf(`{"scheduleItemId":%q,"amountMinor":1200,"payerParticipantId":%q,"splitPolicy":"equal","participantIds":[%q,%q]}`, item.ID, ownerParticipantID, ownerParticipantID, member.ID))
	createRecorder := httptest.NewRecorder()
	createRequest := httptest.NewRequest(http.MethodPost, "/trips/"+tripID+"/days/2026-07-11/expenses/quick", bytes.NewReader(createBody))
	createRequest.Header.Set("Content-Type", "application/json")
	createRequest.Header.Set("Authorization", "Bearer "+ownerToken)
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(createRecorder, createRequest)
	if createRecorder.Code != http.StatusCreated {
		t.Fatalf("expected create expense status %d, got %d with body %s", http.StatusCreated, createRecorder.Code, createRecorder.Body.String())
	}
	var created struct {
		Expense struct {
			ID string `json:"id"`
		} `json:"expense"`
	}
	if err := json.NewDecoder(createRecorder.Body).Decode(&created); err != nil {
		t.Fatalf("decode create response: %v", err)
	}

	getRecorder := httptest.NewRecorder()
	getRequest := httptest.NewRequest(http.MethodGet, "/trips/"+tripID+"/days/2026-07-11/expenses/"+created.Expense.ID, nil)
	getRequest.Header.Set("Authorization", "Bearer "+ownerToken)
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(getRecorder, getRequest)
	if getRecorder.Code != http.StatusOK {
		t.Fatalf("expected get expense status %d, got %d with body %s", http.StatusOK, getRecorder.Code, getRecorder.Body.String())
	}
	var got struct {
		Expense struct {
			ID              string  `json:"id"`
			Memo            *string `json:"memo"`
			DisplayTitle    string  `json:"displayTitle"`
			Currency        string  `json:"currency"`
			ExpenseCategory string  `json:"expenseCategory"`
		} `json:"expense"`
	}
	if err := json.NewDecoder(getRecorder.Body).Decode(&got); err != nil {
		t.Fatalf("decode get response: %v", err)
	}
	if got.Expense.ID != created.Expense.ID || got.Expense.Memo != nil || got.Expense.DisplayTitle != "도톤보리" || got.Expense.Currency != "JPY" || got.Expense.ExpenseCategory != "food" {
		t.Fatalf("unexpected get expense response: %#v", got.Expense)
	}

	patchBody := []byte(fmt.Sprintf(`{"amountMinor":1501,"currency":"USD","expenseCategory":"shopping","payerParticipantId":%q,"splitPolicy":"equal","participantIds":[%q,%q],"memo":"  저녁  ","scheduleItemId":null}`, member.ID, ownerParticipantID, member.ID))
	patchRecorder := httptest.NewRecorder()
	patchRequest := httptest.NewRequest(http.MethodPatch, "/trips/"+tripID+"/days/2026-07-11/expenses/"+created.Expense.ID, bytes.NewReader(patchBody))
	patchRequest.Header.Set("Content-Type", "application/json")
	patchRequest.Header.Set("Authorization", "Bearer "+ownerToken)
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(patchRecorder, patchRequest)
	if patchRecorder.Code != http.StatusOK {
		t.Fatalf("expected patch expense status %d, got %d with body %s", http.StatusOK, patchRecorder.Code, patchRecorder.Body.String())
	}
	var patched struct {
		Expense struct {
			AnchorType      string  `json:"anchorType"`
			AmountMinor     int64   `json:"amountMinor"`
			Currency        string  `json:"currency"`
			ExpenseCategory string  `json:"expenseCategory"`
			Memo            *string `json:"memo"`
			ScheduleItemID  *string `json:"scheduleItemId"`
			Place           struct {
				Name string `json:"name"`
			} `json:"place"`
			Payer struct {
				ParticipantID string `json:"participantId"`
			} `json:"payer"`
			Splits []struct {
				AmountMinor int64 `json:"amountMinor"`
			} `json:"splits"`
		} `json:"expense"`
	}
	if err := json.NewDecoder(patchRecorder.Body).Decode(&patched); err != nil {
		t.Fatalf("decode patch response: %v", err)
	}
	if patched.Expense.AnchorType != "trip_day" || patched.Expense.AmountMinor != 1501 || patched.Expense.Currency != "USD" || patched.Expense.ExpenseCategory != "shopping" || patched.Expense.Memo == nil || *patched.Expense.Memo != "저녁" || patched.Expense.ScheduleItemID != nil || patched.Expense.Place.Name != "장소 없음" || patched.Expense.Payer.ParticipantID != member.ID || len(patched.Expense.Splits) != 2 || patched.Expense.Splits[0].AmountMinor != 751 || patched.Expense.Splits[1].AmountMinor != 750 {
		t.Fatalf("unexpected patch expense response: %#v", patched.Expense)
	}

	deleteRecorder := httptest.NewRecorder()
	deleteRequest := httptest.NewRequest(http.MethodDelete, "/trips/"+tripID+"/days/2026-07-11/expenses/"+created.Expense.ID, nil)
	deleteRequest.Header.Set("Authorization", "Bearer "+ownerToken)
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(deleteRecorder, deleteRequest)
	if deleteRecorder.Code != http.StatusNoContent {
		t.Fatalf("expected delete expense status %d, got %d with body %s", http.StatusNoContent, deleteRecorder.Code, deleteRecorder.Body.String())
	}

	missingRecorder := httptest.NewRecorder()
	missingRequest := httptest.NewRequest(http.MethodGet, "/trips/"+tripID+"/days/2026-07-11/expenses/"+created.Expense.ID, nil)
	missingRequest.Header.Set("Authorization", "Bearer "+ownerToken)
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(missingRecorder, missingRequest)
	if missingRecorder.Code != http.StatusNotFound {
		t.Fatalf("expected missing expense status %d, got %d with body %s", http.StatusNotFound, missingRecorder.Code, missingRecorder.Body.String())
	}
}

func TestCreateQuickExpenseRequiresAuth(t *testing.T) {
	backend := newFakeAuthBackend()
	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodPost, "/trips/00000000-0000-0000-0000-000000000001/days/2026-07-10/expenses/quick", bytes.NewReader([]byte(`{"scheduleItemId":"00000000-0000-0000-0000-000000007001","amountMinor":1,"payerParticipantId":"00000000-0000-0000-0000-000000002001"}`)))
	request.Header.Set("Content-Type", "application/json")

	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(recorder, request)

	if recorder.Code != http.StatusUnauthorized {
		t.Fatalf("expected status %d, got %d with body %s", http.StatusUnauthorized, recorder.Code, recorder.Body.String())
	}
}

func TestCreateQuickExpenseValidationNotFoundAndForbidden(t *testing.T) {
	backend := newFakeAuthBackend()
	ownerToken := loginTestUser(t, backend)
	tripID := createTestTrip(t, backend, ownerToken)
	item := createTestScheduleItem(t, backend, ownerToken, tripID, "2026-07-11", `{"name":"도톤보리","address":"Dotonbori","placeType":"food"}`)
	payerID := backend.participants[tripID][0].ID
	nonParticipantToken := loginTestUserWithSubject(t, backend, "apple-2", "지영")
	bodyFor := func(scheduleItemID string, amountMinor int64, payerParticipantID string, participantIDs []string) string {
		t.Helper()
		payload := map[string]interface{}{
			"scheduleItemId":     scheduleItemID,
			"amountMinor":        amountMinor,
			"payerParticipantId": payerParticipantID,
		}
		payload["splitPolicy"] = "equal"
		if participantIDs != nil {
			payload["participantIds"] = participantIDs
		}
		data, err := json.Marshal(payload)
		if err != nil {
			t.Fatalf("marshal quick expense request: %v", err)
		}
		return string(data)
	}

	tests := []struct {
		name       string
		path       string
		body       string
		token      string
		expectCode int
	}{
		{name: "invalid path date", path: "/trips/" + tripID + "/days/not-a-date/expenses/quick", body: bodyFor(item.ID, 1, payerID, []string{payerID}), token: ownerToken, expectCode: http.StatusBadRequest},
		{name: "invalid amount", path: "/trips/" + tripID + "/days/2026-07-11/expenses/quick", body: bodyFor(item.ID, 0, payerID, []string{payerID}), token: ownerToken, expectCode: http.StatusBadRequest},
		{name: "missing split participants", path: "/trips/" + tripID + "/days/2026-07-11/expenses/quick", body: bodyFor(item.ID, 1, payerID, nil), token: ownerToken, expectCode: http.StatusBadRequest},
		{name: "empty split participants", path: "/trips/" + tripID + "/days/2026-07-11/expenses/quick", body: bodyFor(item.ID, 1, payerID, []string{}), token: ownerToken, expectCode: http.StatusBadRequest},
		{name: "malformed split participant", path: "/trips/" + tripID + "/days/2026-07-11/expenses/quick", body: bodyFor(item.ID, 1, payerID, []string{"not-a-uuid"}), token: ownerToken, expectCode: http.StatusBadRequest},
		{name: "duplicate split participant", path: "/trips/" + tripID + "/days/2026-07-11/expenses/quick", body: bodyFor(item.ID, 1, payerID, []string{payerID, payerID}), token: ownerToken, expectCode: http.StatusBadRequest},
		{name: "non trip split participant", path: "/trips/" + tripID + "/days/2026-07-11/expenses/quick", body: bodyFor(item.ID, 1, payerID, []string{testUUID(2998)}), token: ownerToken, expectCode: http.StatusBadRequest},
		{name: "missing trip", path: "/trips/00000000-0000-0000-0000-000000000404/days/2026-07-11/expenses/quick", body: bodyFor(item.ID, 1, payerID, []string{payerID}), token: ownerToken, expectCode: http.StatusNotFound},
		{name: "out of range", path: "/trips/" + tripID + "/days/2026-07-14/expenses/quick", body: bodyFor(item.ID, 1, payerID, []string{payerID}), token: ownerToken, expectCode: http.StatusNotFound},
		{name: "forbidden", path: "/trips/" + tripID + "/days/2026-07-11/expenses/quick", body: bodyFor(item.ID, 1, payerID, []string{payerID}), token: nonParticipantToken, expectCode: http.StatusForbidden},
		{name: "missing item", path: "/trips/" + tripID + "/days/2026-07-11/expenses/quick", body: bodyFor(testUUID(7999), 1, payerID, []string{payerID}), token: ownerToken, expectCode: http.StatusNotFound},
		{name: "missing payer", path: "/trips/" + tripID + "/days/2026-07-11/expenses/quick", body: bodyFor(item.ID, 1, testUUID(2999), []string{payerID}), token: ownerToken, expectCode: http.StatusNotFound},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			recorder := httptest.NewRecorder()
			request := httptest.NewRequest(http.MethodPost, tt.path, bytes.NewReader([]byte(tt.body)))
			request.Header.Set("Content-Type", "application/json")
			request.Header.Set("Authorization", "Bearer "+tt.token)

			NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(recorder, request)

			if recorder.Code != tt.expectCode {
				t.Fatalf("expected status %d, got %d with body %s", tt.expectCode, recorder.Code, recorder.Body.String())
			}
		})
	}
}

func TestMarkScheduleItemArrivedHandler(t *testing.T) {
	backend := newFakeAuthBackend()
	accessToken := loginTestUser(t, backend)
	tripID := createTestTrip(t, backend, accessToken)
	first := createTestScheduleItem(t, backend, accessToken, tripID, "2026-07-11", `{"name":"도톤보리","address":"Dotonbori","placeType":"food"}`)
	second := createTestScheduleItem(t, backend, accessToken, tripID, "2026-07-11", `{"name":"오사카성","address":"Osakajo","placeType":"sights"}`)

	path := "/trips/" + tripID + "/days/2026-07-11/schedule-items/" + first.ID + "/arrive"
	firstRecorder := httptest.NewRecorder()
	firstRequest := httptest.NewRequest(http.MethodPost, path, nil)
	firstRequest.Header.Set("Authorization", "Bearer "+accessToken)
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(firstRecorder, firstRequest)

	if firstRecorder.Code != http.StatusOK {
		t.Fatalf("expected status %d, got %d with body %s", http.StatusOK, firstRecorder.Code, firstRecorder.Body.String())
	}

	var firstBody struct {
		Day struct {
			Date     string `json:"date"`
			DayOrder int    `json:"dayOrder"`
		} `json:"day"`
		Item struct {
			ID        string  `json:"id"`
			ArrivedAt *string `json:"arrivedAt"`
		} `json:"scheduleItem"`
		Items []struct {
			ID        string  `json:"id"`
			ArrivedAt *string `json:"arrivedAt"`
		} `json:"scheduleItems"`
	}
	if err := json.NewDecoder(firstRecorder.Body).Decode(&firstBody); err != nil {
		t.Fatalf("decode first response: %v", err)
	}
	if firstBody.Day.Date != "2026-07-11" || firstBody.Day.DayOrder != 2 {
		t.Fatalf("unexpected day: %#v", firstBody.Day)
	}
	if firstBody.Item.ID != first.ID || firstBody.Item.ArrivedAt == nil {
		t.Fatalf("expected arrived target item, got %#v", firstBody.Item)
	}
	if len(firstBody.Items) != 2 || firstBody.Items[0].ID != first.ID || firstBody.Items[0].ArrivedAt == nil || firstBody.Items[1].ID != second.ID || firstBody.Items[1].ArrivedAt != nil {
		t.Fatalf("expected full latest snapshot with only first arrived, got %#v", firstBody.Items)
	}

	repeatRecorder := httptest.NewRecorder()
	repeatRequest := httptest.NewRequest(http.MethodPost, path, nil)
	repeatRequest.Header.Set("Authorization", "Bearer "+accessToken)
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(repeatRecorder, repeatRequest)
	if repeatRecorder.Code != http.StatusOK {
		t.Fatalf("expected repeat status %d, got %d with body %s", http.StatusOK, repeatRecorder.Code, repeatRecorder.Body.String())
	}
	var repeatBody struct {
		Item struct {
			ArrivedAt *string `json:"arrivedAt"`
		} `json:"scheduleItem"`
	}
	if err := json.NewDecoder(repeatRecorder.Body).Decode(&repeatBody); err != nil {
		t.Fatalf("decode repeat response: %v", err)
	}
	if repeatBody.Item.ArrivedAt == nil || *repeatBody.Item.ArrivedAt != *firstBody.Item.ArrivedAt {
		t.Fatalf("expected idempotent repeat to preserve arrivedAt, first=%v repeat=%v", firstBody.Item.ArrivedAt, repeatBody.Item.ArrivedAt)
	}
}

func TestMarkScheduleItemArrivedRequiresAuth(t *testing.T) {
	backend := newFakeAuthBackend()
	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodPost, "/trips/00000000-0000-0000-0000-000000000001/days/2026-07-10/schedule-items/00000000-0000-0000-0000-000000005001/arrive", nil)
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(recorder, request)
	if recorder.Code != http.StatusUnauthorized {
		t.Fatalf("expected status %d, got %d with body %s", http.StatusUnauthorized, recorder.Code, recorder.Body.String())
	}
}

func TestMarkScheduleItemArrivedValidationNotFoundForbiddenAndConflict(t *testing.T) {
	backend := newFakeAuthBackend()
	ownerToken := loginTestUser(t, backend)
	tripID := createTestTrip(t, backend, ownerToken)
	first := createTestScheduleItem(t, backend, ownerToken, tripID, "2026-07-11", `{"name":"도톤보리","address":"Dotonbori","placeType":"food"}`)
	second := createTestScheduleItem(t, backend, ownerToken, tripID, "2026-07-11", `{"name":"오사카성","address":"Osakajo","placeType":"sights"}`)
	otherDay := createTestScheduleItem(t, backend, ownerToken, tripID, "2026-07-12", `{"name":"교토","address":"Kyoto","placeType":"sights"}`)
	nonParticipantToken := loginTestUserWithSubject(t, backend, "apple-2", "지영")

	tests := []struct {
		name       string
		path       string
		token      string
		expectCode int
		expectErr  string
	}{
		{name: "invalid trip id", path: "/trips/not-a-uuid/days/2026-07-11/schedule-items/" + first.ID + "/arrive", token: ownerToken, expectCode: http.StatusBadRequest, expectErr: "VALIDATION_ERROR"},
		{name: "invalid date", path: "/trips/" + tripID + "/days/not-a-date/schedule-items/" + first.ID + "/arrive", token: ownerToken, expectCode: http.StatusBadRequest, expectErr: "VALIDATION_ERROR"},
		{name: "invalid item id", path: "/trips/" + tripID + "/days/2026-07-11/schedule-items/not-a-uuid/arrive", token: ownerToken, expectCode: http.StatusBadRequest, expectErr: "VALIDATION_ERROR"},
		{name: "missing trip", path: "/trips/00000000-0000-0000-0000-000000000404/days/2026-07-11/schedule-items/" + first.ID + "/arrive", token: ownerToken, expectCode: http.StatusNotFound, expectErr: "NOT_FOUND"},
		{name: "out of range", path: "/trips/" + tripID + "/days/2026-07-14/schedule-items/" + first.ID + "/arrive", token: ownerToken, expectCode: http.StatusNotFound, expectErr: "NOT_FOUND"},
		{name: "item not in selected day", path: "/trips/" + tripID + "/days/2026-07-11/schedule-items/" + otherDay.ID + "/arrive", token: ownerToken, expectCode: http.StatusNotFound, expectErr: "NOT_FOUND"},
		{name: "forbidden", path: "/trips/" + tripID + "/days/2026-07-11/schedule-items/" + first.ID + "/arrive", token: nonParticipantToken, expectCode: http.StatusForbidden, expectErr: "FORBIDDEN"},
		{name: "later pending conflict", path: "/trips/" + tripID + "/days/2026-07-11/schedule-items/" + second.ID + "/arrive", token: ownerToken, expectCode: http.StatusConflict, expectErr: "CONFLICT"},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			recorder := httptest.NewRecorder()
			request := httptest.NewRequest(http.MethodPost, tt.path, nil)
			request.Header.Set("Authorization", "Bearer "+tt.token)
			NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(recorder, request)
			if recorder.Code != tt.expectCode {
				t.Fatalf("expected status %d, got %d with body %s", tt.expectCode, recorder.Code, recorder.Body.String())
			}
			var body struct {
				Error struct {
					Code string `json:"code"`
				} `json:"error"`
			}
			if err := json.NewDecoder(recorder.Body).Decode(&body); err != nil {
				t.Fatalf("decode response: %v", err)
			}
			if body.Error.Code != tt.expectErr {
				t.Fatalf("expected error %q, got %q", tt.expectErr, body.Error.Code)
			}
		})
	}
}

func TestMarkScheduleItemSkippedAndRestoreHandlers(t *testing.T) {
	backend := newFakeAuthBackend()
	accessToken := loginTestUser(t, backend)
	tripID := createTestTrip(t, backend, accessToken)
	first := createTestScheduleItem(t, backend, accessToken, tripID, "2026-07-11", `{"name":"도톤보리","address":"Dotonbori","placeType":"food"}`)
	second := createTestScheduleItem(t, backend, accessToken, tripID, "2026-07-11", `{"name":"오사카성","address":"Osakajo","placeType":"sights"}`)

	skipPath := "/trips/" + tripID + "/days/2026-07-11/schedule-items/" + first.ID + "/skip"
	skipRecorder := httptest.NewRecorder()
	skipRequest := httptest.NewRequest(http.MethodPost, skipPath, nil)
	skipRequest.Header.Set("Authorization", "Bearer "+accessToken)
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(skipRecorder, skipRequest)
	if skipRecorder.Code != http.StatusOK {
		t.Fatalf("expected skip status %d, got %d with body %s", http.StatusOK, skipRecorder.Code, skipRecorder.Body.String())
	}

	var skipBody struct {
		Item struct {
			ID        string  `json:"id"`
			SkippedAt *string `json:"skippedAt"`
		} `json:"scheduleItem"`
		Items []struct {
			ID        string  `json:"id"`
			SkippedAt *string `json:"skippedAt"`
		} `json:"scheduleItems"`
	}
	if err := json.NewDecoder(skipRecorder.Body).Decode(&skipBody); err != nil {
		t.Fatalf("decode skip response: %v", err)
	}
	if skipBody.Item.ID != first.ID || skipBody.Item.SkippedAt == nil {
		t.Fatalf("expected skipped target item, got %#v", skipBody.Item)
	}
	if len(skipBody.Items) != 2 || skipBody.Items[0].ID != first.ID || skipBody.Items[0].SkippedAt == nil || skipBody.Items[1].ID != second.ID || skipBody.Items[1].SkippedAt != nil {
		t.Fatalf("expected full latest snapshot with only first skipped, got %#v", skipBody.Items)
	}

	repeatRecorder := httptest.NewRecorder()
	repeatRequest := httptest.NewRequest(http.MethodPost, skipPath, nil)
	repeatRequest.Header.Set("Authorization", "Bearer "+accessToken)
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(repeatRecorder, repeatRequest)
	if repeatRecorder.Code != http.StatusOK {
		t.Fatalf("expected repeat skip status %d, got %d with body %s", http.StatusOK, repeatRecorder.Code, repeatRecorder.Body.String())
	}

	restorePath := "/trips/" + tripID + "/days/2026-07-11/schedule-items/" + first.ID + "/restore"
	restoreRecorder := httptest.NewRecorder()
	restoreRequest := httptest.NewRequest(http.MethodPost, restorePath, nil)
	restoreRequest.Header.Set("Authorization", "Bearer "+accessToken)
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(restoreRecorder, restoreRequest)
	if restoreRecorder.Code != http.StatusOK {
		t.Fatalf("expected restore status %d, got %d with body %s", http.StatusOK, restoreRecorder.Code, restoreRecorder.Body.String())
	}

	var restoreBody struct {
		Item struct {
			ID        string  `json:"id"`
			SkippedAt *string `json:"skippedAt"`
		} `json:"scheduleItem"`
	}
	if err := json.NewDecoder(restoreRecorder.Body).Decode(&restoreBody); err != nil {
		t.Fatalf("decode restore response: %v", err)
	}
	if restoreBody.Item.ID != first.ID || restoreBody.Item.SkippedAt != nil {
		t.Fatalf("expected restored pending target item, got %#v", restoreBody.Item)
	}
}

func TestScheduleItemSkipAndRestoreRequiresAuth(t *testing.T) {
	backend := newFakeAuthBackend()
	for _, path := range []string{
		"/trips/00000000-0000-0000-0000-000000000001/days/2026-07-10/schedule-items/00000000-0000-0000-0000-000000005001/skip",
		"/trips/00000000-0000-0000-0000-000000000001/days/2026-07-10/schedule-items/00000000-0000-0000-0000-000000005001/restore",
	} {
		recorder := httptest.NewRecorder()
		request := httptest.NewRequest(http.MethodPost, path, nil)
		NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(recorder, request)
		if recorder.Code != http.StatusUnauthorized {
			t.Fatalf("expected status %d for %s, got %d with body %s", http.StatusUnauthorized, path, recorder.Code, recorder.Body.String())
		}
	}
}

func TestScheduleItemSkipAndRestoreValidationNotFoundForbiddenAndConflict(t *testing.T) {
	backend := newFakeAuthBackend()
	ownerToken := loginTestUser(t, backend)
	tripID := createTestTrip(t, backend, ownerToken)
	first := createTestScheduleItem(t, backend, ownerToken, tripID, "2026-07-11", `{"name":"도톤보리","address":"Dotonbori","placeType":"food"}`)
	second := createTestScheduleItem(t, backend, ownerToken, tripID, "2026-07-11", `{"name":"오사카성","address":"Osakajo","placeType":"sights"}`)
	otherDay := createTestScheduleItem(t, backend, ownerToken, tripID, "2026-07-12", `{"name":"교토","address":"Kyoto","placeType":"sights"}`)
	nonParticipantToken := loginTestUserWithSubject(t, backend, "apple-2", "지영")

	tests := []struct {
		name       string
		path       string
		token      string
		expectCode int
	}{
		{name: "skip invalid item id", path: "/trips/" + tripID + "/days/2026-07-11/schedule-items/not-a-uuid/skip", token: ownerToken, expectCode: http.StatusBadRequest},
		{name: "skip item not in selected day", path: "/trips/" + tripID + "/days/2026-07-11/schedule-items/" + otherDay.ID + "/skip", token: ownerToken, expectCode: http.StatusNotFound},
		{name: "skip forbidden", path: "/trips/" + tripID + "/days/2026-07-11/schedule-items/" + first.ID + "/skip", token: nonParticipantToken, expectCode: http.StatusForbidden},
		{name: "skip later pending conflict", path: "/trips/" + tripID + "/days/2026-07-11/schedule-items/" + second.ID + "/skip", token: ownerToken, expectCode: http.StatusConflict},
		{name: "restore invalid date", path: "/trips/" + tripID + "/days/not-a-date/schedule-items/" + first.ID + "/restore", token: ownerToken, expectCode: http.StatusBadRequest},
		{name: "restore item not in selected day", path: "/trips/" + tripID + "/days/2026-07-11/schedule-items/" + otherDay.ID + "/restore", token: ownerToken, expectCode: http.StatusNotFound},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			recorder := httptest.NewRecorder()
			request := httptest.NewRequest(http.MethodPost, tt.path, nil)
			request.Header.Set("Authorization", "Bearer "+tt.token)
			NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(recorder, request)
			if recorder.Code != tt.expectCode {
				t.Fatalf("expected status %d, got %d with body %s", tt.expectCode, recorder.Code, recorder.Body.String())
			}
		})
	}
}

func TestUpdateScheduleItemHandler(t *testing.T) {
	backend := newFakeAuthBackend()
	accessToken := loginTestUser(t, backend)
	tripID := createTestTrip(t, backend, accessToken)
	created := createTestScheduleItem(t, backend, accessToken, tripID, "2026-07-11", `{
		"name":"우메다 공중정원",
		"address":"Umeda",
		"placeType":"sights"
	}`)

	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodPatch, "/trips/"+tripID+"/days/2026-07-11/schedule-items/"+created.ID, bytes.NewReader([]byte(`{
		"name":"  우메다 스카이빌딩  ",
		"placeType":"food",
		"startTime":"09:30",
		"endTime":"11:00"
	}`)))
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("Authorization", "Bearer "+accessToken)

	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(recorder, request)

	if recorder.Code != http.StatusOK {
		t.Fatalf("expected status %d, got %d with body %s", http.StatusOK, recorder.Code, recorder.Body.String())
	}

	var body struct {
		Item struct {
			ID        string  `json:"id"`
			ItemOrder int     `json:"itemOrder"`
			StartTime *string `json:"startTime"`
			EndTime   *string `json:"endTime"`
			Place     struct {
				ID        string `json:"id"`
				Name      string `json:"name"`
				PlaceType string `json:"placeType"`
				Address   string `json:"address"`
			} `json:"place"`
		} `json:"scheduleItem"`
	}
	if err := json.NewDecoder(recorder.Body).Decode(&body); err != nil {
		t.Fatalf("decode response: %v", err)
	}
	if body.Item.ID != created.ID || body.Item.ItemOrder != 1 || body.Item.Place.ID != created.PlaceID || body.Item.Place.Name != "우메다 스카이빌딩" || body.Item.Place.Address != "Umeda" || body.Item.Place.PlaceType != "food" {
		t.Fatalf("unexpected updated item: %#v", body.Item)
	}
	if body.Item.StartTime == nil || *body.Item.StartTime != "09:30" || body.Item.EndTime == nil || *body.Item.EndTime != "11:00" {
		t.Fatalf("expected response time fields, got start=%v end=%v", body.Item.StartTime, body.Item.EndTime)
	}
}

func TestMoveScheduleItemToDaySuccess(t *testing.T) {
	backend := newFakeAuthBackend()
	ownerToken := loginTestUser(t, backend)
	tripID := createTestTrip(t, backend, ownerToken)
	moving := createTestScheduleItem(t, backend, ownerToken, tripID, "2026-07-11", `{"name":"우메다","address":"Umeda","placeType":"sights"}`)
	createTestScheduleItem(t, backend, ownerToken, tripID, "2026-07-12", `{"name":"도톤보리","address":"Dotonbori","placeType":"food"}`)

	recorder := httptest.NewRecorder()
	path := fmt.Sprintf("/trips/%s/days/2026-07-11/schedule-items/%s/move", tripID, moving.ID)
	request := httptest.NewRequest(http.MethodPost, path, bytes.NewReader([]byte(`{"targetTripDayId":"2026-07-12","clientVersion":1}`)))
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("Authorization", "Bearer "+ownerToken)

	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(recorder, request)

	if recorder.Code != http.StatusOK {
		t.Fatalf("expected status %d, got %d with body %s", http.StatusOK, recorder.Code, recorder.Body.String())
	}
	var body struct {
		MovedScheduleItem struct {
			ID        string `json:"id"`
			ItemOrder int    `json:"itemOrder"`
		} `json:"movedScheduleItem"`
		SourceScheduleItems []struct {
			ID string `json:"id"`
		} `json:"sourceScheduleItems"`
		TargetScheduleItems []struct {
			ID string `json:"id"`
		} `json:"targetScheduleItems"`
	}
	if err := json.NewDecoder(recorder.Body).Decode(&body); err != nil {
		t.Fatalf("decode move response: %v", err)
	}
	if body.MovedScheduleItem.ID != moving.ID || body.MovedScheduleItem.ItemOrder != 2 {
		t.Fatalf("unexpected moved schedule item: %#v", body.MovedScheduleItem)
	}
	if len(body.SourceScheduleItems) != 0 {
		t.Fatalf("expected source day to be empty, got %#v", body.SourceScheduleItems)
	}
	if len(body.TargetScheduleItems) != 2 || body.TargetScheduleItems[1].ID != moving.ID {
		t.Fatalf("expected moved item appended to target response, got %#v", body.TargetScheduleItems)
	}
}

func TestMoveScheduleItemToDayConflict(t *testing.T) {
	backend := newFakeAuthBackend()
	ownerToken := loginTestUser(t, backend)
	tripID := createTestTrip(t, backend, ownerToken)
	moving := createTestScheduleItem(t, backend, ownerToken, tripID, "2026-07-11", `{"name":"우메다","address":"Umeda","placeType":"sights"}`)
	backend.moveErr = tripdomain.ErrConflict

	recorder := httptest.NewRecorder()
	path := fmt.Sprintf("/trips/%s/days/2026-07-11/schedule-items/%s/move", tripID, moving.ID)
	request := httptest.NewRequest(http.MethodPost, path, bytes.NewReader([]byte(`{"targetTripDayId":"2026-07-12","clientVersion":1}`)))
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("Authorization", "Bearer "+ownerToken)

	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(recorder, request)

	if recorder.Code != http.StatusConflict {
		t.Fatalf("expected status %d, got %d with body %s", http.StatusConflict, recorder.Code, recorder.Body.String())
	}
}

func TestReorderScheduleItemsRequiresAuth(t *testing.T) {
	backend := newFakeAuthBackend()
	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodPatch, "/trips/00000000-0000-0000-0000-000000000001/days/2026-07-11/schedule-items/order", bytes.NewReader([]byte(`{"moves":[]}`)))
	request.Header.Set("Content-Type", "application/json")

	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(recorder, request)

	if recorder.Code != http.StatusUnauthorized {
		t.Fatalf("expected status %d, got %d with body %s", http.StatusUnauthorized, recorder.Code, recorder.Body.String())
	}
}

func TestReorderScheduleItemsValidation(t *testing.T) {
	backend := newFakeAuthBackend()
	ownerToken := loginTestUser(t, backend)
	tripID := createTestTrip(t, backend, ownerToken)
	first := createTestScheduleItem(t, backend, ownerToken, tripID, "2026-07-11", `{"name":"우메다","address":"Umeda","placeType":"sights"}`)
	second := createTestScheduleItem(t, backend, ownerToken, tripID, "2026-07-11", `{"name":"도톤보리","address":"Dotonbori","placeType":"food"}`)

	tests := []struct {
		name string
		path string
		body string
	}{
		{name: "invalid trip id", path: "/trips/not-a-uuid/days/2026-07-11/schedule-items/order", body: fmt.Sprintf(`{"moves":[{"scheduleItemId":%q,"beforeScheduleItemId":%q,"clientVersion":1}]}`, first.ID, second.ID)},
		{name: "invalid date", path: "/trips/" + tripID + "/days/not-a-date/schedule-items/order", body: fmt.Sprintf(`{"moves":[{"scheduleItemId":%q,"beforeScheduleItemId":%q,"clientVersion":1}]}`, first.ID, second.ID)},
		{name: "empty moves", path: "/trips/" + tripID + "/days/2026-07-11/schedule-items/order", body: `{"moves":[]}`},
		{name: "both anchors nil", path: "/trips/" + tripID + "/days/2026-07-11/schedule-items/order", body: fmt.Sprintf(`{"moves":[{"scheduleItemId":%q,"beforeScheduleItemId":null,"afterScheduleItemId":null,"clientVersion":1}]}`, first.ID)},
		{name: "invalid client version", path: "/trips/" + tripID + "/days/2026-07-11/schedule-items/order", body: fmt.Sprintf(`{"moves":[{"scheduleItemId":%q,"beforeScheduleItemId":%q,"clientVersion":0}]}`, first.ID, second.ID)},
		{name: "item not in day", path: "/trips/" + tripID + "/days/2026-07-11/schedule-items/order", body: fmt.Sprintf(`{"moves":[{"scheduleItemId":%q,"beforeScheduleItemId":%q,"clientVersion":1}]}`, testUUID(9999), second.ID)},
		{name: "anchor not in day", path: "/trips/" + tripID + "/days/2026-07-11/schedule-items/order", body: fmt.Sprintf(`{"moves":[{"scheduleItemId":%q,"beforeScheduleItemId":%q,"clientVersion":1}]}`, first.ID, testUUID(9999))},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			recorder := httptest.NewRecorder()
			request := httptest.NewRequest(http.MethodPatch, tt.path, bytes.NewReader([]byte(tt.body)))
			request.Header.Set("Content-Type", "application/json")
			request.Header.Set("Authorization", "Bearer "+ownerToken)

			NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(recorder, request)

			if recorder.Code != http.StatusBadRequest {
				t.Fatalf("expected status %d, got %d with body %s", http.StatusBadRequest, recorder.Code, recorder.Body.String())
			}

			var body struct {
				Error struct {
					Code string `json:"code"`
				} `json:"error"`
			}
			if err := json.NewDecoder(recorder.Body).Decode(&body); err != nil {
				t.Fatalf("decode error response: %v", err)
			}
			if body.Error.Code != "VALIDATION_ERROR" {
				t.Fatalf("expected VALIDATION_ERROR, got %q", body.Error.Code)
			}
		})
	}
}

func TestReorderScheduleItemsMapsTimeUpdates(t *testing.T) {
	backend := newFakeAuthBackend()
	ownerToken := loginTestUser(t, backend)
	tripID := createTestTrip(t, backend, ownerToken)
	first := createTestScheduleItem(t, backend, ownerToken, tripID, "2026-07-11", `{"name":"우메다","address":"Umeda","placeType":"sights"}`)
	second := createTestScheduleItem(t, backend, ownerToken, tripID, "2026-07-11", `{"name":"도톤보리","address":"Dotonbori","placeType":"food"}`)

	body := fmt.Sprintf(`{
		"moves":[{"scheduleItemId":%q,"beforeScheduleItemId":%q,"afterScheduleItemId":null,"clientVersion":1}],
		"timeUpdates":[{"scheduleItemId":%q,"expectedStartTime":"13:00","expectedEndTime":"15:00","startTime":"09:00","endTime":"11:00"}]
	}`, second.ID, first.ID, second.ID)
	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodPatch, "/trips/"+tripID+"/days/2026-07-11/schedule-items/order", bytes.NewReader([]byte(body)))
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("Authorization", "Bearer "+ownerToken)

	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(recorder, request)

	if recorder.Code != http.StatusOK {
		t.Fatalf("expected status %d, got %d with body %s", http.StatusOK, recorder.Code, recorder.Body.String())
	}
	if len(backend.reorderRecord.TimeUpdates) != 1 {
		t.Fatalf("expected one mapped time update, got %#v", backend.reorderRecord.TimeUpdates)
	}
	mapped := backend.reorderRecord.TimeUpdates[0]
	if mapped.ItemID != second.ID || *mapped.ExpectedStartTime != "13:00" || *mapped.ExpectedEndTime != "15:00" || *mapped.StartTime != "09:00" || *mapped.EndTime != "11:00" {
		t.Fatalf("unexpected mapped time update: %#v", mapped)
	}
}

func TestReorderScheduleItemsNotFoundForbiddenAndConflict(t *testing.T) {
	backend := newFakeAuthBackend()
	ownerToken := loginTestUser(t, backend)
	tripID := createTestTrip(t, backend, ownerToken)
	first := createTestScheduleItem(t, backend, ownerToken, tripID, "2026-07-11", `{"name":"우메다","address":"Umeda","placeType":"sights"}`)
	second := createTestScheduleItem(t, backend, ownerToken, tripID, "2026-07-11", `{"name":"도톤보리","address":"Dotonbori","placeType":"food"}`)
	nonParticipantToken := loginTestUserWithSubject(t, backend, "apple-2", "지영")
	validBody := fmt.Sprintf(`{"moves":[{"scheduleItemId":%q,"beforeScheduleItemId":%q,"clientVersion":1}]}`, first.ID, second.ID)

	tests := []struct {
		name       string
		path       string
		token      string
		setup      func()
		expectCode int
		expectErr  string
	}{
		{name: "missing trip", path: "/trips/00000000-0000-0000-0000-000000000404/days/2026-07-11/schedule-items/order", token: ownerToken, expectCode: http.StatusNotFound, expectErr: "NOT_FOUND"},
		{name: "out of range", path: "/trips/" + tripID + "/days/2026-07-14/schedule-items/order", token: ownerToken, expectCode: http.StatusNotFound, expectErr: "NOT_FOUND"},
		{name: "forbidden", path: "/trips/" + tripID + "/days/2026-07-11/schedule-items/order", token: nonParticipantToken, expectCode: http.StatusForbidden, expectErr: "FORBIDDEN"},
		{name: "conflict", path: "/trips/" + tripID + "/days/2026-07-11/schedule-items/order", token: ownerToken, setup: func() { backend.reorderErr = tripdomain.ErrConflict }, expectCode: http.StatusConflict, expectErr: "CONFLICT"},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			backend.reorderErr = nil
			if tt.setup != nil {
				tt.setup()
			}
			recorder := httptest.NewRecorder()
			request := httptest.NewRequest(http.MethodPatch, tt.path, bytes.NewReader([]byte(validBody)))
			request.Header.Set("Content-Type", "application/json")
			request.Header.Set("Authorization", "Bearer "+tt.token)

			NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(recorder, request)

			if recorder.Code != tt.expectCode {
				t.Fatalf("expected status %d, got %d with body %s", tt.expectCode, recorder.Code, recorder.Body.String())
			}
			var body struct {
				Error struct {
					Code string `json:"code"`
				} `json:"error"`
			}
			if err := json.NewDecoder(recorder.Body).Decode(&body); err != nil {
				t.Fatalf("decode error response: %v", err)
			}
			if body.Error.Code != tt.expectErr {
				t.Fatalf("expected error code %q, got %q", tt.expectErr, body.Error.Code)
			}
		})
	}
}

func TestUpdateScheduleItemValidation(t *testing.T) {
	backend := newFakeAuthBackend()
	accessToken := loginTestUser(t, backend)
	tripID := createTestTrip(t, backend, accessToken)
	created := createTestScheduleItem(t, backend, accessToken, tripID, "2026-07-11", `{"name":"우메다","address":"Umeda","placeType":"sights"}`)

	tests := []struct {
		name string
		path string
		body string
	}{
		{name: "invalid trip id", path: "/trips/not-a-uuid/days/2026-07-11/schedule-items/" + created.ID, body: `{"name":"도톤보리"}`},
		{name: "invalid date", path: "/trips/" + tripID + "/days/not-a-date/schedule-items/" + created.ID, body: `{"name":"도톤보리"}`},
		{name: "invalid item id", path: "/trips/" + tripID + "/days/2026-07-11/schedule-items/not-a-uuid", body: `{"name":"도톤보리"}`},
		{name: "empty patch", path: "/trips/" + tripID + "/days/2026-07-11/schedule-items/" + created.ID, body: `{}`},
		{name: "unknown field", path: "/trips/" + tripID + "/days/2026-07-11/schedule-items/" + created.ID, body: `{"category":"memo"}`},
		{name: "blank name", path: "/trips/" + tripID + "/days/2026-07-11/schedule-items/" + created.ID, body: `{"name":" "}`},
		{name: "invalid place type", path: "/trips/" + tripID + "/days/2026-07-11/schedule-items/" + created.ID, body: `{"placeType":"museum"}`},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			recorder := httptest.NewRecorder()
			request := httptest.NewRequest(http.MethodPatch, tt.path, bytes.NewReader([]byte(tt.body)))
			request.Header.Set("Content-Type", "application/json")
			request.Header.Set("Authorization", "Bearer "+accessToken)

			NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(recorder, request)

			if recorder.Code != http.StatusBadRequest {
				t.Fatalf("expected status %d, got %d with body %s", http.StatusBadRequest, recorder.Code, recorder.Body.String())
			}
		})
	}
}

func TestUpdateScheduleItemNotFoundAndForbidden(t *testing.T) {
	backend := newFakeAuthBackend()
	ownerToken := loginTestUser(t, backend)
	tripID := createTestTrip(t, backend, ownerToken)
	created := createTestScheduleItem(t, backend, ownerToken, tripID, "2026-07-11", `{"name":"우메다","address":"Umeda","placeType":"sights"}`)
	nonParticipantToken := loginTestUserWithSubject(t, backend, "apple-2", "지영")

	tests := []struct {
		name       string
		path       string
		token      string
		expectCode int
	}{
		{name: "missing trip", path: "/trips/00000000-0000-0000-0000-000000000404/days/2026-07-11/schedule-items/" + created.ID, token: ownerToken, expectCode: http.StatusNotFound},
		{name: "out of range", path: "/trips/" + tripID + "/days/2026-07-14/schedule-items/" + created.ID, token: ownerToken, expectCode: http.StatusNotFound},
		{name: "item not in selected day", path: "/trips/" + tripID + "/days/2026-07-12/schedule-items/" + created.ID, token: ownerToken, expectCode: http.StatusNotFound},
		{name: "forbidden", path: "/trips/" + tripID + "/days/2026-07-11/schedule-items/" + created.ID, token: nonParticipantToken, expectCode: http.StatusForbidden},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			recorder := httptest.NewRecorder()
			request := httptest.NewRequest(http.MethodPatch, tt.path, bytes.NewReader([]byte(`{"name":"도톤보리"}`)))
			request.Header.Set("Content-Type", "application/json")
			request.Header.Set("Authorization", "Bearer "+tt.token)

			NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(recorder, request)

			if recorder.Code != tt.expectCode {
				t.Fatalf("expected status %d, got %d with body %s", tt.expectCode, recorder.Code, recorder.Body.String())
			}
		})
	}
}

func TestDeleteScheduleItemHandler(t *testing.T) {
	backend := newFakeAuthBackend()
	accessToken := loginTestUser(t, backend)
	tripID := createTestTrip(t, backend, accessToken)
	created := createTestScheduleItem(t, backend, accessToken, tripID, "2026-07-11", `{"name":"우메다","address":"Umeda","placeType":"sights"}`)

	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodDelete, "/trips/"+tripID+"/days/2026-07-11/schedule-items/"+created.ID, nil)
	request.Header.Set("Authorization", "Bearer "+accessToken)

	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(recorder, request)

	if recorder.Code != http.StatusNoContent {
		t.Fatalf("expected status %d, got %d with body %s", http.StatusNoContent, recorder.Code, recorder.Body.String())
	}
	if recorder.Body.Len() != 0 {
		t.Fatalf("expected empty body, got %q", recorder.Body.String())
	}

	getRecorder := httptest.NewRecorder()
	getRequest := httptest.NewRequest(http.MethodGet, "/trips/"+tripID+"/days/2026-07-11/schedule-items", nil)
	getRequest.Header.Set("Authorization", "Bearer "+accessToken)
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(getRecorder, getRequest)
	if getRecorder.Code != http.StatusOK {
		t.Fatalf("expected get status %d, got %d with body %s", http.StatusOK, getRecorder.Code, getRecorder.Body.String())
	}
	var getBody struct {
		Items []interface{} `json:"scheduleItems"`
	}
	if err := json.NewDecoder(getRecorder.Body).Decode(&getBody); err != nil {
		t.Fatalf("decode get response: %v", err)
	}
	if len(getBody.Items) != 0 {
		t.Fatalf("expected item to be removed, got %#v", getBody.Items)
	}
}

func TestDeleteScheduleItemRequiresAuthBeforeValidation(t *testing.T) {
	backend := newFakeAuthBackend()
	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodDelete, "/trips/not-a-uuid/days/2026-07-10/schedule-items/not-a-uuid", nil)

	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(recorder, request)

	if recorder.Code != http.StatusUnauthorized {
		t.Fatalf("expected status %d, got %d with body %s", http.StatusUnauthorized, recorder.Code, recorder.Body.String())
	}
}

func TestDeleteScheduleItemValidationNotFoundAndForbidden(t *testing.T) {
	backend := newFakeAuthBackend()
	ownerToken := loginTestUser(t, backend)
	tripID := createTestTrip(t, backend, ownerToken)
	created := createTestScheduleItem(t, backend, ownerToken, tripID, "2026-07-11", `{"name":"우메다","address":"Umeda","placeType":"sights"}`)
	nonParticipantToken := loginTestUserWithSubject(t, backend, "apple-2", "지영")

	tests := []struct {
		name       string
		path       string
		token      string
		expectCode int
	}{
		{name: "invalid trip id", path: "/trips/not-a-uuid/days/2026-07-11/schedule-items/" + created.ID, token: ownerToken, expectCode: http.StatusBadRequest},
		{name: "invalid date", path: "/trips/" + tripID + "/days/not-a-date/schedule-items/" + created.ID, token: ownerToken, expectCode: http.StatusBadRequest},
		{name: "invalid item id", path: "/trips/" + tripID + "/days/2026-07-11/schedule-items/not-a-uuid", token: ownerToken, expectCode: http.StatusBadRequest},
		{name: "missing trip", path: "/trips/00000000-0000-0000-0000-000000000404/days/2026-07-11/schedule-items/" + created.ID, token: ownerToken, expectCode: http.StatusNotFound},
		{name: "out of range", path: "/trips/" + tripID + "/days/2026-07-14/schedule-items/" + created.ID, token: ownerToken, expectCode: http.StatusNotFound},
		{name: "item not in selected day", path: "/trips/" + tripID + "/days/2026-07-12/schedule-items/" + created.ID, token: ownerToken, expectCode: http.StatusNotFound},
		{name: "forbidden", path: "/trips/" + tripID + "/days/2026-07-11/schedule-items/" + created.ID, token: nonParticipantToken, expectCode: http.StatusForbidden},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			recorder := httptest.NewRecorder()
			request := httptest.NewRequest(http.MethodDelete, tt.path, nil)
			request.Header.Set("Authorization", "Bearer "+tt.token)

			NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(recorder, request)

			if recorder.Code != tt.expectCode {
				t.Fatalf("expected status %d, got %d with body %s", tt.expectCode, recorder.Code, recorder.Body.String())
			}
		})
	}
}

func TestSearchDestinationsHandlerReturnsCityResults(t *testing.T) {
	backend := newFakeAuthBackend()
	accessToken := loginTestUser(t, backend)
	provider := &fakePlaceProvider{destinationResults: []placedomain.DestinationSearchResult{{
		CityName:        "오사카",
		CountryName:     "일본",
		CountryCode:     "JP",
		DisplayName:     "오사카, 일본",
		Latitude:        34.6937,
		Longitude:       135.5023,
		RadiusMeters:    25000,
		Provider:        placedomain.DestinationProviderGoogle,
		ProviderPlaceID: "google-city-osaka",
	}}}

	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodGet, "/destinations/search?query=%20%EC%98%A4%EC%82%AC%EC%B9%B4%20&limit=3", nil)
	request.Header.Set("Authorization", "Bearer "+accessToken)

	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true, PlaceProvider: provider}).ServeHTTP(recorder, request)

	if recorder.Code != http.StatusOK {
		t.Fatalf("expected status %d, got %d with body %s", http.StatusOK, recorder.Code, recorder.Body.String())
	}
	if !provider.destinationCalled || provider.destinationInput.Query != "오사카" || provider.destinationInput.Limit != 3 {
		t.Fatalf("expected destination provider input, got called=%v input=%#v", provider.destinationCalled, provider.destinationInput)
	}
	var body struct {
		Results []struct {
			DisplayName     string `json:"displayName"`
			ProviderPlaceID string `json:"providerPlaceId"`
		} `json:"results"`
	}
	if err := json.NewDecoder(recorder.Body).Decode(&body); err != nil {
		t.Fatalf("decode response: %v", err)
	}
	if len(body.Results) != 1 || body.Results[0].DisplayName != "오사카, 일본" || body.Results[0].ProviderPlaceID != "google-city-osaka" {
		t.Fatalf("unexpected destination results: %#v", body.Results)
	}
}

func TestSearchDestinationsRequiresAuth(t *testing.T) {
	backend := newFakeAuthBackend()
	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodGet, "/destinations/search?query=%EC%98%A4%EC%82%AC%EC%B9%B4", nil)
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true, PlaceProvider: &fakePlaceProvider{}}).ServeHTTP(recorder, request)

	if recorder.Code != http.StatusUnauthorized {
		t.Fatalf("expected status %d, got %d with body %s", http.StatusUnauthorized, recorder.Code, recorder.Body.String())
	}
}

func TestSearchDestinationsValidation(t *testing.T) {
	backend := newFakeAuthBackend()
	accessToken := loginTestUser(t, backend)
	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodGet, "/destinations/search?query=%EC%98%A4", nil)
	request.Header.Set("Authorization", "Bearer "+accessToken)

	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true, PlaceProvider: &fakePlaceProvider{}}).ServeHTTP(recorder, request)

	if recorder.Code != http.StatusBadRequest {
		t.Fatalf("expected status %d, got %d with body %s", http.StatusBadRequest, recorder.Code, recorder.Body.String())
	}
}

func TestSearchGooglePlacesHandlerReturnsResults(t *testing.T) {
	backend := newFakeAuthBackend()
	accessToken := loginTestUser(t, backend)
	tripID := createTestTrip(t, backend, accessToken)
	provider := &fakePlaceProvider{results: []placedomain.SearchResult{
		{GooglePlaceID: "google-1", DisplayName: "도톤보리", FormattedAddress: "Osaka", PrimaryType: "tourist_attraction"},
	}}

	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodGet, "/trips/"+tripID+"/days/2026-07-11/places/google/search?query=%20%EB%8F%84%ED%86%A4%EB%B3%B4%EB%A6%AC%20&limit=3", nil)
	request.Header.Set("Authorization", "Bearer "+accessToken)

	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true, PlaceProvider: provider}).ServeHTTP(recorder, request)

	if recorder.Code != http.StatusOK {
		t.Fatalf("expected status %d, got %d with body %s", http.StatusOK, recorder.Code, recorder.Body.String())
	}
	if provider.input.Query != "도톤보리" || provider.input.Limit != 3 {
		t.Fatalf("expected provider input to be trimmed with limit, got %#v", provider.input)
	}

	var body struct {
		Results []struct {
			GooglePlaceID    string `json:"googlePlaceId"`
			DisplayName      string `json:"displayName"`
			FormattedAddress string `json:"formattedAddress"`
			PrimaryType      string `json:"primaryType"`
		} `json:"results"`
	}
	if err := json.NewDecoder(recorder.Body).Decode(&body); err != nil {
		t.Fatalf("decode response: %v", err)
	}
	if len(body.Results) != 1 || body.Results[0].GooglePlaceID != "google-1" || body.Results[0].DisplayName != "도톤보리" || body.Results[0].FormattedAddress != "Osaka" || body.Results[0].PrimaryType != "tourist_attraction" {
		t.Fatalf("unexpected search results: %#v", body.Results)
	}
	if len(backend.dayScheduleItems) != 0 {
		t.Fatalf("expected search not to persist schedule items, got %#v", backend.dayScheduleItems)
	}
}

func TestSearchGooglePlacesHandlerReturnsMapMetadataAndPhotoToken(t *testing.T) {
	backend := newFakeAuthBackend()
	accessToken := loginTestUser(t, backend)
	tripID := createTestTrip(t, backend, accessToken)
	rating := 4.5
	reviewCount := 12304
	openNow := true
	provider := &fakePlaceProvider{results: []placedomain.SearchResult{{
		GooglePlaceID:          "google-1",
		DisplayName:            "우메다 스카이 빌딩",
		FormattedAddress:       "Osaka",
		PrimaryType:            "tourist_attraction",
		PrimaryTypeDisplayName: "관광명소",
		Latitude:               34.7053,
		Longitude:              135.4905,
		Rating:                 &rating,
		UserRatingCount:        &reviewCount,
		OpenNow:                &openNow,
		GoogleMapsURI:          "https://maps.google.com/?cid=1",
		Photo: &placedomain.SearchResultPhoto{
			Name:     "places/google-1/photos/photo-1",
			WidthPx:  600,
			HeightPx: 400,
			AuthorAttributions: []placedomain.PhotoAttribution{{
				DisplayName: "Google User",
				URI:         "https://maps.google.com/contrib/1",
			}},
		},
	}}}

	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodGet, "/trips/"+tripID+"/days/2026-07-11/places/google/search?query=%EC%9A%B0%EB%A9%94%EB%8B%A4&latitude=34.7&longitude=135.5&radiusMeters=1200", nil)
	request.Header.Set("Authorization", "Bearer "+accessToken)

	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true, PlaceProvider: provider}).ServeHTTP(recorder, request)

	if recorder.Code != http.StatusOK {
		t.Fatalf("expected status %d, got %d with body %s", http.StatusOK, recorder.Code, recorder.Body.String())
	}
	if provider.input.Limit != 10 || provider.input.LocationBias == nil || provider.input.LocationBias.Latitude != 34.7 || provider.input.LocationBias.Longitude != 135.5 || provider.input.LocationBias.RadiusMeters != 1200 {
		t.Fatalf("expected default limit and location bias, got %#v", provider.input)
	}
	var body struct {
		Results []struct {
			GooglePlaceID          string   `json:"googlePlaceId"`
			DisplayName            string   `json:"displayName"`
			FormattedAddress       string   `json:"formattedAddress"`
			PrimaryType            string   `json:"primaryType"`
			PrimaryTypeDisplayName string   `json:"primaryTypeDisplayName"`
			Latitude               float64  `json:"latitude"`
			Longitude              float64  `json:"longitude"`
			Rating                 *float64 `json:"rating"`
			UserRatingCount        *int     `json:"userRatingCount"`
			OpenNow                *bool    `json:"openNow"`
			GoogleMapsURI          string   `json:"googleMapsUri"`
			Photo                  *struct {
				Token              string `json:"token"`
				WidthPx            int    `json:"widthPx"`
				HeightPx           int    `json:"heightPx"`
				AuthorAttributions []struct {
					DisplayName string `json:"displayName"`
					URI         string `json:"uri"`
				} `json:"authorAttributions"`
			} `json:"photo"`
		} `json:"results"`
	}
	if err := json.NewDecoder(recorder.Body).Decode(&body); err != nil {
		t.Fatalf("decode response: %v", err)
	}
	if len(body.Results) != 1 {
		t.Fatalf("expected one result, got %#v", body.Results)
	}
	result := body.Results[0]
	if result.PrimaryTypeDisplayName != "관광명소" || result.Latitude != 34.7053 || result.Longitude != 135.4905 || result.Rating == nil || *result.Rating != 4.5 || result.UserRatingCount == nil || *result.UserRatingCount != 12304 || result.OpenNow == nil || !*result.OpenNow || result.GoogleMapsURI == "" {
		t.Fatalf("expected rich metadata, got %#v", result)
	}
	if result.Photo == nil || result.Photo.Token == "" || strings.Contains(result.Photo.Token, "places/") || len(result.Photo.AuthorAttributions) != 1 || result.Photo.AuthorAttributions[0].DisplayName != "Google User" {
		t.Fatalf("expected signed photo token and attribution, got %#v", result.Photo)
	}
}

func TestGooglePlaceDetailsAndPhotoHandlers(t *testing.T) {
	backend := newFakeAuthBackend()
	accessToken := loginTestUser(t, backend)
	tripID := createTestTrip(t, backend, accessToken)
	provider := &fakePlaceProvider{
		description: placedomain.GooglePlaceDescription{GooglePlaceID: "google-1", DisplayName: "우메다 스카이 빌딩", FormattedAddress: "일본 오사카부 오사카시 기타구", Description: "공중정원 전망대로 유명한 오사카 대표 명소입니다."},
		photo:       placedomain.GooglePlacePhoto{URI: "https://lh3.googleusercontent.com/photo"},
		results: []placedomain.SearchResult{{
			GooglePlaceID:    "google-1",
			DisplayName:      "우메다 스카이 빌딩",
			FormattedAddress: "Osaka",
			PrimaryType:      "tourist_attraction",
			Latitude:         34.7053,
			Longitude:        135.4905,
			Photo:            &placedomain.SearchResultPhoto{Name: "places/google-1/photos/photo-1"},
		}},
	}
	router := NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true, PlaceProvider: provider})

	detailRecorder := httptest.NewRecorder()
	detailRequest := httptest.NewRequest(http.MethodGet, "/trips/"+tripID+"/days/2026-07-11/places/google/google-1/details", nil)
	detailRequest.Header.Set("Authorization", "Bearer "+accessToken)
	router.ServeHTTP(detailRecorder, detailRequest)
	if detailRecorder.Code != http.StatusOK {
		t.Fatalf("expected details status %d, got %d with body %s", http.StatusOK, detailRecorder.Code, detailRecorder.Body.String())
	}
	if !provider.descriptionCalled || provider.descriptionInput.GooglePlaceID != "google-1" {
		t.Fatalf("expected selected details provider call, got called=%v input=%#v", provider.descriptionCalled, provider.descriptionInput)
	}
	var detailBody struct {
		GooglePlaceID    string `json:"googlePlaceId"`
		DisplayName      string `json:"displayName"`
		FormattedAddress string `json:"formattedAddress"`
		Description      string `json:"description"`
	}
	if err := json.NewDecoder(detailRecorder.Body).Decode(&detailBody); err != nil {
		t.Fatalf("decode details response: %v", err)
	}
	if detailBody.DisplayName != "우메다 스카이 빌딩" || detailBody.FormattedAddress != "일본 오사카부 오사카시 기타구" || detailBody.Description != "공중정원 전망대로 유명한 오사카 대표 명소입니다." {
		t.Fatalf("unexpected details body %#v", detailBody)
	}

	searchRecorder := httptest.NewRecorder()
	searchRequest := httptest.NewRequest(http.MethodGet, "/trips/"+tripID+"/days/2026-07-11/places/google/search?query=%EC%9A%B0%EB%A9%94%EB%8B%A4", nil)
	searchRequest.Header.Set("Authorization", "Bearer "+accessToken)
	router.ServeHTTP(searchRecorder, searchRequest)
	if searchRecorder.Code != http.StatusOK {
		t.Fatalf("expected search status %d, got %d with body %s", http.StatusOK, searchRecorder.Code, searchRecorder.Body.String())
	}
	var searchBody struct {
		Results []struct {
			Photo *struct {
				Token string `json:"token"`
			} `json:"photo"`
		} `json:"results"`
	}
	if err := json.NewDecoder(searchRecorder.Body).Decode(&searchBody); err != nil {
		t.Fatalf("decode search response: %v", err)
	}
	photoToken := searchBody.Results[0].Photo.Token

	photoRecorder := httptest.NewRecorder()
	photoRequest := httptest.NewRequest(http.MethodGet, "/trips/"+tripID+"/days/2026-07-11/places/google/photos/"+photoToken+"?maxWidthPx=240", nil)
	photoRequest.Header.Set("Authorization", "Bearer "+accessToken)
	router.ServeHTTP(photoRecorder, photoRequest)
	if photoRecorder.Code != http.StatusFound {
		t.Fatalf("expected photo status %d, got %d with body %s", http.StatusFound, photoRecorder.Code, photoRecorder.Body.String())
	}
	if provider.photoInput.Name != "places/google-1/photos/photo-1" || provider.photoInput.MaxWidthPx != 240 {
		t.Fatalf("expected photo provider input to restore raw photo name, got %#v", provider.photoInput)
	}
	if photoRecorder.Header().Get("Location") != "https://lh3.googleusercontent.com/photo" || photoRecorder.Header().Get("Cache-Control") != "no-store" {
		t.Fatalf("expected redirect with no-store headers, got location=%q cache=%q", photoRecorder.Header().Get("Location"), photoRecorder.Header().Get("Cache-Control"))
	}
}

func TestSearchGooglePlacesRequiresAuth(t *testing.T) {
	backend := newFakeAuthBackend()
	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodGet, "/trips/00000000-0000-0000-0000-000000000001/days/2026-07-10/places/google/search?query=%EB%8F%84%ED%86%A4%EB%B3%B4%EB%A6%AC", nil)

	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true, PlaceProvider: &fakePlaceProvider{}}).ServeHTTP(recorder, request)

	if recorder.Code != http.StatusUnauthorized {
		t.Fatalf("expected status %d, got %d with body %s", http.StatusUnauthorized, recorder.Code, recorder.Body.String())
	}
}

func TestSearchGooglePlacesValidation(t *testing.T) {
	backend := newFakeAuthBackend()
	accessToken := loginTestUser(t, backend)
	tripID := createTestTrip(t, backend, accessToken)

	tests := []string{
		"/trips/not-a-uuid/days/2026-07-10/places/google/search?query=%EB%8F%84%ED%86%A4%EB%B3%B4%EB%A6%AC",
		"/trips/" + tripID + "/days/not-a-date/places/google/search?query=%EB%8F%84%ED%86%A4%EB%B3%B4%EB%A6%AC",
		"/trips/" + tripID + "/days/2026-07-10/places/google/search?query=%EB%8F%84",
		"/trips/" + tripID + "/days/2026-07-10/places/google/search?query=%EB%8F%84%ED%86%A4%EB%B3%B4%EB%A6%AC&limit=11",
	}
	for _, path := range tests {
		t.Run(path, func(t *testing.T) {
			provider := &fakePlaceProvider{}
			recorder := httptest.NewRecorder()
			request := httptest.NewRequest(http.MethodGet, path, nil)
			request.Header.Set("Authorization", "Bearer "+accessToken)

			NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true, PlaceProvider: provider}).ServeHTTP(recorder, request)

			if recorder.Code != http.StatusBadRequest {
				t.Fatalf("expected status %d, got %d with body %s", http.StatusBadRequest, recorder.Code, recorder.Body.String())
			}
			if provider.called {
				t.Fatal("expected invalid request not to call provider")
			}
		})
	}
}

func TestSearchGooglePlacesNotFoundAndForbidden(t *testing.T) {
	backend := newFakeAuthBackend()
	ownerToken := loginTestUser(t, backend)
	tripID := createTestTrip(t, backend, ownerToken)
	nonParticipantToken := loginTestUserWithSubject(t, backend, "apple-2", "지영")

	tests := []struct {
		name       string
		path       string
		token      string
		expectCode int
	}{
		{name: "missing trip", path: "/trips/00000000-0000-0000-0000-000000000404/days/2026-07-10/places/google/search?query=%EB%8F%84%ED%86%A4%EB%B3%B4%EB%A6%AC", token: ownerToken, expectCode: http.StatusNotFound},
		{name: "out of range", path: "/trips/" + tripID + "/days/2026-07-14/places/google/search?query=%EB%8F%84%ED%86%A4%EB%B3%B4%EB%A6%AC", token: ownerToken, expectCode: http.StatusNotFound},
		{name: "forbidden", path: "/trips/" + tripID + "/days/2026-07-10/places/google/search?query=%EB%8F%84%ED%86%A4%EB%B3%B4%EB%A6%AC", token: nonParticipantToken, expectCode: http.StatusForbidden},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			provider := &fakePlaceProvider{}
			recorder := httptest.NewRecorder()
			request := httptest.NewRequest(http.MethodGet, tt.path, nil)
			request.Header.Set("Authorization", "Bearer "+tt.token)

			NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true, PlaceProvider: provider}).ServeHTTP(recorder, request)

			if recorder.Code != tt.expectCode {
				t.Fatalf("expected status %d, got %d with body %s", tt.expectCode, recorder.Code, recorder.Body.String())
			}
			if provider.called {
				t.Fatal("expected auth/range failure not to call provider")
			}
		})
	}
}

func TestSearchGooglePlacesProviderErrors(t *testing.T) {
	backend := newFakeAuthBackend()
	accessToken := loginTestUser(t, backend)
	tripID := createTestTrip(t, backend, accessToken)
	tests := []struct {
		name       string
		err        error
		expectCode int
		expectBody string
	}{
		{name: "unavailable", err: placedomain.ErrProviderUnavailable, expectCode: http.StatusBadGateway, expectBody: "PLACE_PROVIDER_UNAVAILABLE"},
		{name: "rate limited", err: placedomain.ErrProviderRateLimited, expectCode: http.StatusTooManyRequests, expectBody: "PLACE_PROVIDER_RATE_LIMITED"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			recorder := httptest.NewRecorder()
			request := httptest.NewRequest(http.MethodGet, "/trips/"+tripID+"/days/2026-07-10/places/google/search?query=%EB%8F%84%ED%86%A4%EB%B3%B4%EB%A6%AC", nil)
			request.Header.Set("Authorization", "Bearer "+accessToken)

			NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true, PlaceProvider: &fakePlaceProvider{err: tt.err}}).ServeHTTP(recorder, request)

			if recorder.Code != tt.expectCode {
				t.Fatalf("expected status %d, got %d with body %s", tt.expectCode, recorder.Code, recorder.Body.String())
			}
			var body struct {
				Error struct {
					Code string `json:"code"`
				} `json:"error"`
			}
			if err := json.NewDecoder(recorder.Body).Decode(&body); err != nil {
				t.Fatalf("decode response: %v", err)
			}
			if body.Error.Code != tt.expectBody {
				t.Fatalf("expected error code %q, got %q", tt.expectBody, body.Error.Code)
			}
		})
	}
}

func TestTripPlaceBookmarkHandlers(t *testing.T) {
	backend := newFakeAuthBackend()
	accessToken := loginTestUser(t, backend)
	tripID := createTestTrip(t, backend, accessToken)
	provider := &fakePlaceProvider{details: placedomain.GooglePlaceDetails{
		GooglePlaceID:    "google-airport-1",
		DisplayName:      "간사이공항",
		FormattedAddress: "Kansai International Airport",
		Latitude:         34.4347,
		Longitude:        135.244,
		PrimaryType:      "airport",
		Types:            []string{"airport", "point_of_interest"},
	}}
	router := NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true, PlaceProvider: provider})

	createRecorder := httptest.NewRecorder()
	createRequest := httptest.NewRequest(http.MethodPost, "/trips/"+tripID+"/place-bookmarks/google", bytes.NewReader([]byte(`{"googlePlaceId":"google-airport-1"}`)))
	createRequest.Header.Set("Content-Type", "application/json")
	createRequest.Header.Set("Authorization", "Bearer "+accessToken)
	router.ServeHTTP(createRecorder, createRequest)
	if createRecorder.Code != http.StatusCreated {
		t.Fatalf("expected create status %d, got %d with body %s", http.StatusCreated, createRecorder.Code, createRecorder.Body.String())
	}
	var created struct {
		Bookmark struct {
			ID       string `json:"id"`
			Category string `json:"category"`
			Place    struct {
				Name          string `json:"name"`
				PlaceType     string `json:"placeType"`
				RoutablePlace struct {
					GooglePlaceID string  `json:"googlePlaceId"`
					Latitude      float64 `json:"latitude"`
				} `json:"routablePlace"`
			} `json:"place"`
		} `json:"bookmark"`
	}
	if err := json.NewDecoder(createRecorder.Body).Decode(&created); err != nil {
		t.Fatalf("decode create response: %v", err)
	}
	if created.Bookmark.ID == "" || created.Bookmark.Category != "transport" || created.Bookmark.Place.PlaceType != "transport" || created.Bookmark.Place.RoutablePlace.GooglePlaceID != "google-airport-1" {
		t.Fatalf("unexpected create body %#v", created.Bookmark)
	}

	listRecorder := httptest.NewRecorder()
	listRequest := httptest.NewRequest(http.MethodGet, "/trips/"+tripID+"/place-bookmarks", nil)
	listRequest.Header.Set("Authorization", "Bearer "+accessToken)
	router.ServeHTTP(listRecorder, listRequest)
	if listRecorder.Code != http.StatusOK {
		t.Fatalf("expected list status %d, got %d with body %s", http.StatusOK, listRecorder.Code, listRecorder.Body.String())
	}
	var listed struct {
		Bookmarks []struct {
			ID       string `json:"id"`
			Category string `json:"category"`
		} `json:"bookmarks"`
	}
	if err := json.NewDecoder(listRecorder.Body).Decode(&listed); err != nil {
		t.Fatalf("decode list response: %v", err)
	}
	if len(listed.Bookmarks) != 1 || listed.Bookmarks[0].ID != created.Bookmark.ID || listed.Bookmarks[0].Category != "transport" {
		t.Fatalf("unexpected list body %#v", listed.Bookmarks)
	}

	deleteRecorder := httptest.NewRecorder()
	deleteRequest := httptest.NewRequest(http.MethodDelete, "/trips/"+tripID+"/place-bookmarks/"+created.Bookmark.ID, nil)
	deleteRequest.Header.Set("Authorization", "Bearer "+accessToken)
	router.ServeHTTP(deleteRecorder, deleteRequest)
	if deleteRecorder.Code != http.StatusNoContent {
		t.Fatalf("expected delete status %d, got %d with body %s", http.StatusNoContent, deleteRecorder.Code, deleteRecorder.Body.String())
	}
}

func TestCreateGooglePlaceScheduleItemHandler(t *testing.T) {
	backend := newFakeAuthBackend()
	accessToken := loginTestUser(t, backend)
	tripID := createTestTrip(t, backend, accessToken)
	provider := &fakePlaceProvider{details: placedomain.GooglePlaceDetails{
		GooglePlaceID:    "google-1",
		DisplayName:      "도톤보리",
		FormattedAddress: "Osaka",
		Latitude:         34.6687,
		Longitude:        135.5013,
		PrimaryType:      "tourist_attraction",
		Types:            []string{"tourist_attraction", "point_of_interest"},
	}}

	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodPost, "/trips/"+tripID+"/days/2026-07-11/places/google/schedule-items", bytes.NewReader([]byte(`{"googlePlaceId":"google-1","duplicateConfirmed":false,"title":"오전 산책","startTime":"09:30","endTime":"11:00","memo":"강가 산책하기"}`)))
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("Authorization", "Bearer "+accessToken)

	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true, PlaceProvider: provider}).ServeHTTP(recorder, request)

	if recorder.Code != http.StatusCreated {
		t.Fatalf("expected status %d, got %d with body %s", http.StatusCreated, recorder.Code, recorder.Body.String())
	}
	if !provider.detailsCalled || provider.detailsInput.GooglePlaceID != "google-1" {
		t.Fatalf("expected provider details call, got called=%v input=%#v", provider.detailsCalled, provider.detailsInput)
	}

	var body struct {
		Day struct {
			Date     string `json:"date"`
			DayOrder int    `json:"dayOrder"`
		} `json:"day"`
		Item struct {
			ItemOrder int     `json:"itemOrder"`
			StartTime *string `json:"startTime"`
			EndTime   *string `json:"endTime"`
			Place     struct {
				ID        string `json:"id"`
				Name      string `json:"name"`
				PlaceType string `json:"placeType"`
				Address   string `json:"address"`
			} `json:"place"`
			PlaceSchedule struct {
				Title string  `json:"title"`
				Memo  *string `json:"memo"`
			} `json:"placeSchedule"`
		} `json:"scheduleItem"`
	}
	if err := json.NewDecoder(recorder.Body).Decode(&body); err != nil {
		t.Fatalf("decode response: %v", err)
	}
	if body.Day.Date != "2026-07-11" || body.Day.DayOrder != 2 || body.Item.ItemOrder != 1 || body.Item.Place.Name != "도톤보리" || body.Item.Place.PlaceType != "sights" {
		t.Fatalf("unexpected response %#v", body)
	}
	if body.Item.PlaceSchedule.Title != "오전 산책" || body.Item.PlaceSchedule.Memo == nil || *body.Item.PlaceSchedule.Memo != "강가 산책하기" || body.Item.StartTime == nil || *body.Item.StartTime != "09:30" || body.Item.EndTime == nil || *body.Item.EndTime != "11:00" {
		t.Fatalf("expected schedule details in response, got %#v", body.Item)
	}
	if len(backend.dayScheduleItems[tripID+":2026-07-11"]) != 1 {
		t.Fatalf("expected created schedule item, got %#v", backend.dayScheduleItems)
	}

	provider.detailsCalled = false
	recorder = httptest.NewRecorder()
	request = httptest.NewRequest(http.MethodPost, "/trips/"+tripID+"/days/2026-07-12/places/google/schedule-items", bytes.NewReader([]byte(`{"googlePlaceId":"google-1","duplicateConfirmed":false,"title":"저녁 산책"}`)))
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("Authorization", "Bearer "+accessToken)

	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true, PlaceProvider: provider}).ServeHTTP(recorder, request)

	if recorder.Code != http.StatusCreated {
		t.Fatalf("expected reuse status %d, got %d with body %s", http.StatusCreated, recorder.Code, recorder.Body.String())
	}
	if provider.detailsCalled {
		t.Fatal("expected existing trip Google place to be reused without provider details call")
	}
	if len(backend.tripPlaces) != 1 {
		t.Fatalf("expected one trip place reused across days, got %#v", backend.tripPlaces)
	}
}

func TestCreateGooglePlaceScheduleItemDuplicateConfirmation(t *testing.T) {
	backend := newFakeAuthBackend()
	accessToken := loginTestUser(t, backend)
	tripID := createTestTrip(t, backend, accessToken)
	provider := &fakePlaceProvider{details: placedomain.GooglePlaceDetails{
		GooglePlaceID:    "google-dup",
		DisplayName:      "도톤보리",
		FormattedAddress: "Osaka",
		Latitude:         34.6687,
		Longitude:        135.5013,
		PrimaryType:      "tourist_attraction",
		Types:            []string{"tourist_attraction"},
	}}

	create := func(body string) *httptest.ResponseRecorder {
		recorder := httptest.NewRecorder()
		request := httptest.NewRequest(http.MethodPost, "/trips/"+tripID+"/days/2026-07-11/places/google/schedule-items", bytes.NewReader([]byte(body)))
		request.Header.Set("Content-Type", "application/json")
		request.Header.Set("Authorization", "Bearer "+accessToken)
		NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true, PlaceProvider: provider}).ServeHTTP(recorder, request)
		return recorder
	}

	if recorder := create(`{"googlePlaceId":"google-dup","duplicateConfirmed":false,"title":"첫 방문"}`); recorder.Code != http.StatusCreated {
		t.Fatalf("expected first create status %d, got %d with body %s", http.StatusCreated, recorder.Code, recorder.Body.String())
	}

	recorder := create(`{"googlePlaceId":"google-dup","duplicateConfirmed":false,"title":"다시 방문","memo":"야경 보기"}`)
	if recorder.Code != http.StatusConflict {
		t.Fatalf("expected duplicate status %d, got %d with body %s", http.StatusConflict, recorder.Code, recorder.Body.String())
	}
	var errorBody struct {
		Error struct {
			Code    string                   `json:"code"`
			Details []map[string]interface{} `json:"details"`
		} `json:"error"`
	}
	if err := json.NewDecoder(recorder.Body).Decode(&errorBody); err != nil {
		t.Fatalf("decode duplicate error: %v", err)
	}
	if errorBody.Error.Code != "DUPLICATE_DAY_PLACE_CONFIRMATION_REQUIRED" || len(errorBody.Error.Details) != 1 || errorBody.Error.Details[0]["googlePlaceId"] != "google-dup" || errorBody.Error.Details[0]["tripPlaceId"] == "" {
		t.Fatalf("unexpected duplicate error %#v", errorBody)
	}

	if recorder := create(`{"googlePlaceId":"google-dup","duplicateConfirmed":true,"title":"다시 방문","memo":"야경 보기"}`); recorder.Code != http.StatusCreated {
		t.Fatalf("expected confirmed duplicate status %d, got %d with body %s", http.StatusCreated, recorder.Code, recorder.Body.String())
	}
	if len(backend.dayScheduleItems[tripID+":2026-07-11"]) != 2 {
		t.Fatalf("expected confirmed duplicate to create second item, got %#v", backend.dayScheduleItems[tripID+":2026-07-11"])
	}
}

func TestCreateGooglePlaceScheduleItemsBatchHandler(t *testing.T) {
	backend := newFakeAuthBackend()
	accessToken := loginTestUser(t, backend)
	tripID := createTestTrip(t, backend, accessToken)
	provider := &fakePlaceProvider{detailsByID: map[string]placedomain.GooglePlaceDetails{
		"google-1": {
			GooglePlaceID:    "google-1",
			DisplayName:      "도톤보리",
			FormattedAddress: "Osaka",
			Latitude:         34.6687,
			Longitude:        135.5013,
			PrimaryType:      "tourist_attraction",
			Types:            []string{"tourist_attraction"},
		},
		"google-2": {
			GooglePlaceID:    "google-2",
			DisplayName:      "우메다",
			FormattedAddress: "Umeda",
			Latitude:         34.7055,
			Longitude:        135.4982,
			PrimaryType:      "point_of_interest",
			Types:            []string{"point_of_interest"},
		},
	}}

	createBatch := func(body string) *httptest.ResponseRecorder {
		recorder := httptest.NewRecorder()
		request := httptest.NewRequest(http.MethodPost, "/trips/"+tripID+"/days/2026-07-11/places/google/schedule-items/batch", bytes.NewReader([]byte(body)))
		request.Header.Set("Content-Type", "application/json")
		request.Header.Set("Authorization", "Bearer "+accessToken)
		NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true, PlaceProvider: provider}).ServeHTTP(recorder, request)
		return recorder
	}

	recorder := createBatch(`{"items":[{"googlePlaceId":"google-1"},{"googlePlaceId":"google-2"}]}`)
	if recorder.Code != http.StatusCreated {
		t.Fatalf("expected batch status %d, got %d with body %s", http.StatusCreated, recorder.Code, recorder.Body.String())
	}
	var body struct {
		CreatedScheduleItems []struct {
			ItemOrder int `json:"itemOrder"`
			Place     struct {
				Name string `json:"name"`
			} `json:"place"`
			PlaceSchedule struct {
				Title string `json:"title"`
			} `json:"placeSchedule"`
			StartTime *string `json:"startTime"`
			EndTime   *string `json:"endTime"`
		} `json:"createdScheduleItems"`
		ScheduleItems []struct {
			ItemOrder int `json:"itemOrder"`
		} `json:"scheduleItems"`
	}
	if err := json.NewDecoder(recorder.Body).Decode(&body); err != nil {
		t.Fatalf("decode batch response: %v", err)
	}
	if len(body.CreatedScheduleItems) != 2 || body.CreatedScheduleItems[0].Place.Name != "도톤보리" || body.CreatedScheduleItems[1].Place.Name != "우메다" {
		t.Fatalf("expected created items in request order, got %#v", body.CreatedScheduleItems)
	}
	if body.CreatedScheduleItems[0].PlaceSchedule.Title != "도톤보리" || body.CreatedScheduleItems[0].StartTime != nil || body.CreatedScheduleItems[0].EndTime != nil {
		t.Fatalf("expected provider title and empty time fields, got %#v", body.CreatedScheduleItems[0])
	}
	if len(body.ScheduleItems) != 2 || body.ScheduleItems[0].ItemOrder != 1 || body.ScheduleItems[1].ItemOrder != 2 {
		t.Fatalf("expected latest ordered schedule items, got %#v", body.ScheduleItems)
	}

	recorder = createBatch(`{"items":[{"googlePlaceId":"google-1"}]}`)
	if recorder.Code != http.StatusCreated {
		t.Fatalf("expected duplicate Google place batch to append with status %d, got %d with body %s", http.StatusCreated, recorder.Code, recorder.Body.String())
	}
	if len(backend.dayScheduleItems[tripID+":2026-07-11"]) != 3 {
		t.Fatalf("expected duplicate Google place batch to append a third item, got %#v", backend.dayScheduleItems[tripID+":2026-07-11"])
	}
}

func TestCreateGooglePlaceScheduleItemValidationAuthAndProviderErrors(t *testing.T) {
	backend := newFakeAuthBackend()
	accessToken := loginTestUser(t, backend)
	tripID := createTestTrip(t, backend, accessToken)
	nonParticipantToken := loginTestUserWithSubject(t, backend, "apple-2", "지영")
	tests := []struct {
		name       string
		path       string
		token      string
		body       string
		provider   *fakePlaceProvider
		expectCode int
		expectErr  string
	}{
		{name: "requires auth", path: "/trips/" + tripID + "/days/2026-07-10/places/google/schedule-items", token: "", body: `{"googlePlaceId":"google-1","duplicateConfirmed":false,"title":"도톤보리"}`, provider: &fakePlaceProvider{}, expectCode: http.StatusUnauthorized, expectErr: "UNAUTHORIZED"},
		{name: "invalid trip id", path: "/trips/not-a-uuid/days/2026-07-10/places/google/schedule-items", token: accessToken, body: `{"googlePlaceId":"google-1","duplicateConfirmed":false,"title":"도톤보리"}`, provider: &fakePlaceProvider{}, expectCode: http.StatusBadRequest, expectErr: "VALIDATION_ERROR"},
		{name: "blank google place id", path: "/trips/" + tripID + "/days/2026-07-10/places/google/schedule-items", token: accessToken, body: `{"googlePlaceId":" ","duplicateConfirmed":false,"title":"도톤보리"}`, provider: &fakePlaceProvider{}, expectCode: http.StatusBadRequest, expectErr: "VALIDATION_ERROR"},
		{name: "out of range", path: "/trips/" + tripID + "/days/2026-07-14/places/google/schedule-items", token: accessToken, body: `{"googlePlaceId":"google-1","duplicateConfirmed":false,"title":"도톤보리"}`, provider: &fakePlaceProvider{}, expectCode: http.StatusNotFound, expectErr: "NOT_FOUND"},
		{name: "forbidden", path: "/trips/" + tripID + "/days/2026-07-10/places/google/schedule-items", token: nonParticipantToken, body: `{"googlePlaceId":"google-1","duplicateConfirmed":false,"title":"도톤보리"}`, provider: &fakePlaceProvider{}, expectCode: http.StatusForbidden, expectErr: "FORBIDDEN"},
		{name: "provider unavailable", path: "/trips/" + tripID + "/days/2026-07-10/places/google/schedule-items", token: accessToken, body: `{"googlePlaceId":"google-1","duplicateConfirmed":false,"title":"도톤보리"}`, provider: &fakePlaceProvider{detailsErr: placedomain.ErrProviderUnavailable}, expectCode: http.StatusBadGateway, expectErr: "PLACE_PROVIDER_UNAVAILABLE"},
		{name: "provider rate limited", path: "/trips/" + tripID + "/days/2026-07-10/places/google/schedule-items", token: accessToken, body: `{"googlePlaceId":"google-1","duplicateConfirmed":false,"title":"도톤보리"}`, provider: &fakePlaceProvider{detailsErr: placedomain.ErrProviderRateLimited}, expectCode: http.StatusTooManyRequests, expectErr: "PLACE_PROVIDER_RATE_LIMITED"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			recorder := httptest.NewRecorder()
			request := httptest.NewRequest(http.MethodPost, tt.path, bytes.NewReader([]byte(tt.body)))
			request.Header.Set("Content-Type", "application/json")
			if tt.token != "" {
				request.Header.Set("Authorization", "Bearer "+tt.token)
			}

			NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true, PlaceProvider: tt.provider}).ServeHTTP(recorder, request)

			if recorder.Code != tt.expectCode {
				t.Fatalf("expected status %d, got %d with body %s", tt.expectCode, recorder.Code, recorder.Body.String())
			}
			var body struct {
				Error struct {
					Code string `json:"code"`
				} `json:"error"`
			}
			if err := json.NewDecoder(recorder.Body).Decode(&body); err != nil {
				t.Fatalf("decode response: %v", err)
			}
			if body.Error.Code != tt.expectErr {
				t.Fatalf("expected error code %q, got %q", tt.expectErr, body.Error.Code)
			}
		})
	}
}

func TestCreateRoutePreviewHandler(t *testing.T) {
	backend := newFakeAuthBackend()
	accessToken := loginTestUser(t, backend)
	tripID := createTestTrip(t, backend, accessToken)
	item, err := backend.CreateGooglePlaceScheduleItem(context.Background(), placedomain.CreateGooglePlaceScheduleItemRecord{
		TripID:             tripID,
		TripDayID:          "2026-07-10",
		GooglePlaceID:      "google-1",
		Name:               "도톤보리",
		Address:            "Dotonbori",
		PlaceType:          "food",
		Latitude:           34.6687,
		Longitude:          135.5013,
		DuplicateConfirmed: true,
		Title:              "도톤보리",
	})
	if err != nil {
		t.Fatalf("create google schedule fixture: %v", err)
	}
	transfers := 1
	provider := &fakeRouteProvider{result: routedomain.ProviderPreviewResult{
		DurationSeconds: 1200,
		DistanceMeters:  3500,
		EncodedPolyline: "_p~iF~ps|U_ulLnnqC_mqNvxq`@",
		Bounds: &routedomain.GeoBounds{
			Northeast: routedomain.GeoPoint{Latitude: 34.7, Longitude: 135.6},
			Southwest: routedomain.GeoPoint{Latitude: 34.6, Longitude: 135.5},
		},
		TransferCount: &transfers,
	}}

	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodPost, "/trips/"+tripID+"/days/2026-07-10/schedule-items/"+item.ID+"/route-preview", bytes.NewReader([]byte(`{"origin":{"latitude":34.6,"longitude":135.5},"mode":"walking"}`)))
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("Authorization", "Bearer "+accessToken)
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true, RouteProvider: provider}).ServeHTTP(recorder, request)

	if recorder.Code != http.StatusOK {
		t.Fatalf("expected status %d, got %d with body %s", http.StatusOK, recorder.Code, recorder.Body.String())
	}
	if !provider.called || provider.input.Mode != "walking" || provider.input.Destination.Latitude != 34.6687 {
		t.Fatalf("unexpected provider input: %#v", provider.input)
	}
	var body struct {
		Mode    string `json:"mode"`
		Summary struct {
			DurationSeconds int    `json:"durationSeconds"`
			DistanceMeters  int    `json:"distanceMeters"`
			SummaryText     string `json:"summaryText"`
		} `json:"summary"`
		Map *struct {
			EncodedPolyline string `json:"encodedPolyline"`
		} `json:"map"`
	}
	if err := json.NewDecoder(recorder.Body).Decode(&body); err != nil {
		t.Fatalf("decode response: %v", err)
	}
	if body.Mode != "walking" || body.Summary.DurationSeconds != 1200 || body.Summary.DistanceMeters != 3500 || body.Summary.SummaryText == "환승 1회" || body.Map == nil || body.Map.EncodedPolyline == "" {
		t.Fatalf("unexpected route preview response: %#v", body)
	}
}

func TestCreateRoutePreviewUnsupportedManualPlace(t *testing.T) {
	backend := newFakeAuthBackend()
	accessToken := loginTestUser(t, backend)
	tripID := createTestTrip(t, backend, accessToken)
	item := createTestScheduleItem(t, backend, accessToken, tripID, "2026-07-10", `{"name":"수동 장소","address":"Address","placeType":"sights"}`)

	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodPost, "/trips/"+tripID+"/days/2026-07-10/schedule-items/"+item.ID+"/route-preview", bytes.NewReader([]byte(`{"origin":{"latitude":34.6,"longitude":135.5}}`)))
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("Authorization", "Bearer "+accessToken)
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true, RouteProvider: &fakeRouteProvider{}}).ServeHTTP(recorder, request)

	if recorder.Code != http.StatusConflict {
		t.Fatalf("expected status %d, got %d with body %s", http.StatusConflict, recorder.Code, recorder.Body.String())
	}
	var body struct {
		Error struct {
			Code string `json:"code"`
		} `json:"error"`
	}
	if err := json.NewDecoder(recorder.Body).Decode(&body); err != nil {
		t.Fatalf("decode response: %v", err)
	}
	if body.Error.Code != "ROUTE_PREVIEW_UNSUPPORTED_PLACE" {
		t.Fatalf("expected unsupported code, got %q", body.Error.Code)
	}
}

func TestUpdateTripHandler(t *testing.T) {
	backend := newFakeAuthBackend()
	accessToken := loginTestUser(t, backend)
	tripID := createTestTrip(t, backend, accessToken)

	requestBody := []byte(`{
		"name":"  오사카 4박 5일  ",
		"endDate":"2026-07-14",
		"defaultCurrency":"USD"
	}`)
	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodPatch, "/trips/"+tripID, bytes.NewReader(requestBody))
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("Authorization", "Bearer "+accessToken)

	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(recorder, request)

	if recorder.Code != http.StatusOK {
		t.Fatalf("expected status %d, got %d with body %s", http.StatusOK, recorder.Code, recorder.Body.String())
	}

	var body struct {
		Trip struct {
			ID              string `json:"id"`
			Name            string `json:"name"`
			StartDate       string `json:"startDate"`
			EndDate         string `json:"endDate"`
			DefaultCurrency string `json:"defaultCurrency"`
			UpdatedAt       string `json:"updatedAt"`
		} `json:"trip"`
	}
	if err := json.NewDecoder(recorder.Body).Decode(&body); err != nil {
		t.Fatalf("decode response: %v", err)
	}
	if body.Trip.ID != tripID || body.Trip.Name != "오사카 4박 5일" {
		t.Fatalf("unexpected updated trip: %#v", body.Trip)
	}
	if body.Trip.StartDate != "2026-07-10" || body.Trip.EndDate != "2026-07-14" || body.Trip.DefaultCurrency != "USD" {
		t.Fatalf("unexpected merged update: %#v", body.Trip)
	}
	if body.Trip.UpdatedAt == "" {
		t.Fatalf("expected updatedAt in response: %#v", body.Trip)
	}
}

func TestUpdateTripAllowsPastDates(t *testing.T) {
	backend := newFakeAuthBackend()
	accessToken := loginTestUser(t, backend)
	tripID := createTestTrip(t, backend, accessToken)

	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodPatch, "/trips/"+tripID, bytes.NewReader([]byte(`{
		"startDate":"2026-06-01",
		"endDate":"2026-06-03"
	}`)))
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("Authorization", "Bearer "+accessToken)

	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(recorder, request)

	if recorder.Code != http.StatusOK {
		t.Fatalf("expected status %d, got %d with body %s", http.StatusOK, recorder.Code, recorder.Body.String())
	}
}

func TestUpdateTripDateRangeUpdatesVirtualDays(t *testing.T) {
	backend := newFakeAuthBackend()
	accessToken := loginTestUser(t, backend)
	tripID := createTestTrip(t, backend, accessToken)

	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodPatch, "/trips/"+tripID, bytes.NewReader([]byte(`{
		"startDate":"2026-07-11",
		"endDate":"2026-07-12"
	}`)))
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("Authorization", "Bearer "+accessToken)

	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(recorder, request)

	if recorder.Code != http.StatusOK {
		t.Fatalf("expected status %d, got %d with body %s", http.StatusOK, recorder.Code, recorder.Body.String())
	}

	detailRecorder := httptest.NewRecorder()
	detailRequest := httptest.NewRequest(http.MethodGet, "/trips/"+tripID, nil)
	detailRequest.Header.Set("Authorization", "Bearer "+accessToken)
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(detailRecorder, detailRequest)

	if detailRecorder.Code != http.StatusOK {
		t.Fatalf("expected detail status %d, got %d with body %s", http.StatusOK, detailRecorder.Code, detailRecorder.Body.String())
	}
	var body struct {
		Days []struct {
			Date     string `json:"date"`
			DayOrder int    `json:"dayOrder"`
		} `json:"days"`
	}
	if err := json.NewDecoder(detailRecorder.Body).Decode(&body); err != nil {
		t.Fatalf("decode detail response: %v", err)
	}
	if len(body.Days) != 2 {
		t.Fatalf("expected 2 synced days, got %#v", body.Days)
	}
	if body.Days[0].Date != "2026-07-11" || body.Days[0].DayOrder != 1 || body.Days[1].Date != "2026-07-12" || body.Days[1].DayOrder != 2 {
		t.Fatalf("unexpected synced days: %#v", body.Days)
	}
}

func TestUpdateTripRequiresAuth(t *testing.T) {
	backend := newFakeAuthBackend()
	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodPatch, "/trips/00000000-0000-0000-0000-000000000001", bytes.NewReader([]byte(`{"name":"도쿄"}`)))
	request.Header.Set("Content-Type", "application/json")

	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(recorder, request)

	if recorder.Code != http.StatusUnauthorized {
		t.Fatalf("expected status %d, got %d with body %s", http.StatusUnauthorized, recorder.Code, recorder.Body.String())
	}
}

func TestUpdateTripValidation(t *testing.T) {
	backend := newFakeAuthBackend()
	accessToken := loginTestUser(t, backend)
	tripID := createTestTrip(t, backend, accessToken)

	tests := []struct {
		name string
		path string
		body string
	}{
		{name: "invalid id", path: "/trips/not-a-uuid", body: `{"name":"도쿄"}`},
		{name: "empty patch", path: "/trips/" + tripID, body: `{}`},
		{name: "invalid name", path: "/trips/" + tripID, body: `{"name":" "}`},
		{name: "merged date range", path: "/trips/" + tripID, body: `{"startDate":"2026-07-14"}`},
		{name: "invalid currency", path: "/trips/" + tripID, body: `{"defaultCurrency":"XYZ"}`},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			recorder := httptest.NewRecorder()
			request := httptest.NewRequest(http.MethodPatch, tt.path, bytes.NewReader([]byte(tt.body)))
			request.Header.Set("Content-Type", "application/json")
			request.Header.Set("Authorization", "Bearer "+accessToken)

			NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(recorder, request)

			if recorder.Code != http.StatusBadRequest {
				t.Fatalf("expected status %d, got %d with body %s", http.StatusBadRequest, recorder.Code, recorder.Body.String())
			}
			var body struct {
				Error struct {
					Code string `json:"code"`
				} `json:"error"`
			}
			if err := json.NewDecoder(recorder.Body).Decode(&body); err != nil {
				t.Fatalf("decode response: %v", err)
			}
			if body.Error.Code != "VALIDATION_ERROR" {
				t.Fatalf("expected VALIDATION_ERROR, got %q", body.Error.Code)
			}
		})
	}
}

func TestUpdateTripNotFound(t *testing.T) {
	backend := newFakeAuthBackend()
	accessToken := loginTestUser(t, backend)
	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodPatch, "/trips/00000000-0000-0000-0000-000000000404", bytes.NewReader([]byte(`{"name":"도쿄"}`)))
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("Authorization", "Bearer "+accessToken)

	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(recorder, request)

	if recorder.Code != http.StatusNotFound {
		t.Fatalf("expected status %d, got %d with body %s", http.StatusNotFound, recorder.Code, recorder.Body.String())
	}
}

func TestUpdateTripForbiddenDoesNotChangeTrip(t *testing.T) {
	backend := newFakeAuthBackend()
	ownerToken := loginTestUser(t, backend)
	tripID := createTestTrip(t, backend, ownerToken)
	memberToken := loginTestUserWithSubject(t, backend, "apple-2", "지영")
	backend.participants[tripID] = append(backend.participants[tripID], tripdomain.Participant{
		ID:          testUUID(2000),
		TripID:      tripID,
		UserID:      "user-2",
		Role:        "member",
		DisplayName: "지영",
		JoinedAt:    time.Date(2026, 6, 22, 15, 0, 0, 0, time.UTC),
	})

	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodPatch, "/trips/"+tripID, bytes.NewReader([]byte(`{"name":"도쿄"}`)))
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("Authorization", "Bearer "+memberToken)

	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(recorder, request)

	if recorder.Code != http.StatusForbidden {
		t.Fatalf("expected status %d, got %d with body %s", http.StatusForbidden, recorder.Code, recorder.Body.String())
	}
	if backend.trips[tripID].Name != "오사카 3박 4일" {
		t.Fatalf("expected forbidden update not to mutate trip, got %#v", backend.trips[tripID])
	}
}

func TestDeleteTripHandler(t *testing.T) {
	backend := newFakeAuthBackend()
	accessToken := loginTestUser(t, backend)
	tripID := createTestTrip(t, backend, accessToken)

	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodDelete, "/trips/"+tripID, nil)
	request.Header.Set("Authorization", "Bearer "+accessToken)

	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(recorder, request)

	if recorder.Code != http.StatusNoContent {
		t.Fatalf("expected status %d, got %d with body %s", http.StatusNoContent, recorder.Code, recorder.Body.String())
	}
	if recorder.Body.Len() != 0 {
		t.Fatalf("expected empty body, got %q", recorder.Body.String())
	}
	if _, ok := backend.trips[tripID]; ok {
		t.Fatalf("expected trip %s to be deleted", tripID)
	}
	if _, ok := backend.participants[tripID]; ok {
		t.Fatalf("expected participants for %s to be deleted", tripID)
	}

	listRecorder := httptest.NewRecorder()
	listRequest := httptest.NewRequest(http.MethodGet, "/trips", nil)
	listRequest.Header.Set("Authorization", "Bearer "+accessToken)
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(listRecorder, listRequest)
	if listRecorder.Code != http.StatusOK {
		t.Fatalf("expected list status %d, got %d with body %s", http.StatusOK, listRecorder.Code, listRecorder.Body.String())
	}
	var listBody struct {
		Trips []interface{} `json:"trips"`
	}
	if err := json.NewDecoder(listRecorder.Body).Decode(&listBody); err != nil {
		t.Fatalf("decode list response: %v", err)
	}
	if len(listBody.Trips) != 0 {
		t.Fatalf("expected deleted trip to be removed from list, got %#v", listBody.Trips)
	}

	detailRecorder := httptest.NewRecorder()
	detailRequest := httptest.NewRequest(http.MethodGet, "/trips/"+tripID, nil)
	detailRequest.Header.Set("Authorization", "Bearer "+accessToken)
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(detailRecorder, detailRequest)
	if detailRecorder.Code != http.StatusNotFound {
		t.Fatalf("expected deleted detail status %d, got %d with body %s", http.StatusNotFound, detailRecorder.Code, detailRecorder.Body.String())
	}
}

func TestDeleteTripRequiresAuthBeforeValidation(t *testing.T) {
	backend := newFakeAuthBackend()
	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodDelete, "/trips/not-a-uuid", nil)

	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(recorder, request)

	if recorder.Code != http.StatusUnauthorized {
		t.Fatalf("expected status %d, got %d with body %s", http.StatusUnauthorized, recorder.Code, recorder.Body.String())
	}
}

func TestDeleteTripValidation(t *testing.T) {
	backend := newFakeAuthBackend()
	accessToken := loginTestUser(t, backend)
	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodDelete, "/trips/not-a-uuid", nil)
	request.Header.Set("Authorization", "Bearer "+accessToken)

	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(recorder, request)

	if recorder.Code != http.StatusBadRequest {
		t.Fatalf("expected status %d, got %d with body %s", http.StatusBadRequest, recorder.Code, recorder.Body.String())
	}
	var body struct {
		Error struct {
			Code string `json:"code"`
		} `json:"error"`
	}
	if err := json.NewDecoder(recorder.Body).Decode(&body); err != nil {
		t.Fatalf("decode response: %v", err)
	}
	if body.Error.Code != "VALIDATION_ERROR" {
		t.Fatalf("expected VALIDATION_ERROR, got %q", body.Error.Code)
	}
}

func TestDeleteTripNotFound(t *testing.T) {
	backend := newFakeAuthBackend()
	accessToken := loginTestUser(t, backend)
	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodDelete, "/trips/00000000-0000-0000-0000-000000000404", nil)
	request.Header.Set("Authorization", "Bearer "+accessToken)

	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(recorder, request)

	if recorder.Code != http.StatusNotFound {
		t.Fatalf("expected status %d, got %d with body %s", http.StatusNotFound, recorder.Code, recorder.Body.String())
	}
}

func TestDeleteTripForbiddenDoesNotDeleteTrip(t *testing.T) {
	backend := newFakeAuthBackend()
	ownerToken := loginTestUser(t, backend)
	tripID := createTestTrip(t, backend, ownerToken)
	memberToken := loginTestUserWithSubject(t, backend, "apple-2", "지영")
	backend.participants[tripID] = append(backend.participants[tripID], tripdomain.Participant{
		ID:          testUUID(2000),
		TripID:      tripID,
		UserID:      "user-2",
		Role:        "member",
		DisplayName: "지영",
		JoinedAt:    time.Date(2026, 6, 22, 15, 0, 0, 0, time.UTC),
	})

	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodDelete, "/trips/"+tripID, nil)
	request.Header.Set("Authorization", "Bearer "+memberToken)

	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(recorder, request)

	if recorder.Code != http.StatusForbidden {
		t.Fatalf("expected status %d, got %d with body %s", http.StatusForbidden, recorder.Code, recorder.Body.String())
	}
	if _, ok := backend.trips[tripID]; !ok {
		t.Fatalf("expected forbidden delete not to remove trip %s", tripID)
	}
	if len(backend.participants[tripID]) != 2 {
		t.Fatalf("expected forbidden delete not to remove participants, got %#v", backend.participants[tripID])
	}
}

func TestDeleteTripRetryAfterSuccessReturnsNotFound(t *testing.T) {
	backend := newFakeAuthBackend()
	accessToken := loginTestUser(t, backend)
	tripID := createTestTrip(t, backend, accessToken)

	firstRecorder := httptest.NewRecorder()
	firstRequest := httptest.NewRequest(http.MethodDelete, "/trips/"+tripID, nil)
	firstRequest.Header.Set("Authorization", "Bearer "+accessToken)
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(firstRecorder, firstRequest)
	if firstRecorder.Code != http.StatusNoContent {
		t.Fatalf("expected first delete status %d, got %d with body %s", http.StatusNoContent, firstRecorder.Code, firstRecorder.Body.String())
	}

	secondRecorder := httptest.NewRecorder()
	secondRequest := httptest.NewRequest(http.MethodDelete, "/trips/"+tripID, nil)
	secondRequest.Header.Set("Authorization", "Bearer "+accessToken)
	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(secondRecorder, secondRequest)
	if secondRecorder.Code != http.StatusNotFound {
		t.Fatalf("expected retry status %d, got %d with body %s", http.StatusNotFound, secondRecorder.Code, secondRecorder.Body.String())
	}
}

func TestReadyReturnsServiceUnavailable(t *testing.T) {
	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodGet, "/ready", nil)

	NewRouter(fakeReadiness{err: errors.New("db down")}).ServeHTTP(recorder, request)

	if recorder.Code != http.StatusServiceUnavailable {
		t.Fatalf("expected status %d, got %d", http.StatusServiceUnavailable, recorder.Code)
	}

	var body struct {
		Error struct {
			Code    string        `json:"code"`
			Message string        `json:"message"`
			Details []interface{} `json:"details"`
		} `json:"error"`
	}
	if err := json.NewDecoder(recorder.Body).Decode(&body); err != nil {
		t.Fatalf("decode response: %v", err)
	}
	if body.Error.Code != "SERVICE_UNAVAILABLE" {
		t.Fatalf("expected SERVICE_UNAVAILABLE, got %q", body.Error.Code)
	}
	if body.Error.Message != "database is not ready" {
		t.Fatalf("expected database is not ready, got %q", body.Error.Message)
	}
	if len(body.Error.Details) != 0 {
		t.Fatalf("expected empty details, got %#v", body.Error.Details)
	}
}

type fakeAuthBackend struct {
	fakeReadiness
	users             map[string]auth.User
	identityUser      map[string]string
	sessions          map[string]auth.Session
	deletedUsers      map[string]bool
	trips             map[string]tripdomain.Trip
	participants      map[string][]tripdomain.Participant
	tripPlaces        map[string]tripdomain.TripPlaceSummary
	googleTripPlaces  map[string]string
	placeBookmarks    map[string]placedomain.TripPlaceBookmark
	dayLodgingPlaces  map[string]tripdomain.TripPlaceSummary
	dayScheduleItems  map[string][]tripdomain.ScheduleItem
	tripExpenses      map[string][]tripdomain.DayExpenseListItem
	listTripExpensesQ string
	tripExpenseDetail map[string]tripdomain.Expense
	dayExpenses       map[string][]tripdomain.DayExpenseListItem
	tripInvites       map[string]tripdomain.TripInvite
	pushTokens        map[string]notification.PushToken
	notifications     map[string][]notification.UserNotification
	flights           map[string]flightdomain.FlightDetail
	personalDetails   map[string]flightdomain.PersonalDetail
	meetings          map[string]meetingdomain.Meeting
	meetingMembers    map[string][]meetingdomain.MeetingMember
	meetingInvites    map[string]meetingdomain.MeetingInvite
	events            map[string]meetingdomain.Event
	eventParticipants map[string][]meetingdomain.EventParticipant
	eventExpenses     map[string][]tripdomain.Expense
	reorderErr        error
	reorderRecord     tripdomain.ReorderScheduleItemsRecord
	moveErr           error
	arrivalErr        error
	skipErr           error
	restoreErr        error
	listedTrips       []tripdomain.ListItem
	listTripsUserID   string
	nextUser          int
	nextSession       int
	nextTrip          int
	nextInvite        int
	nextPlace         int
	nextScheduleItem  int
	nextExpense       int
	nextFlight        int
	nextPersonal      int
	nextMeeting       int
	nextMeetingMember int
	nextEvent         int
	nextEventMember   int
}

func (b *fakeAuthBackend) TripToday() time.Time {
	return time.Date(2026, 6, 21, 12, 0, 0, 0, time.UTC)
}

func loginTestUser(t *testing.T, backend *fakeAuthBackend) string {
	t.Helper()
	return loginTestUserWithSubject(t, backend, "apple-1", "민수")
}

type testUserSession struct {
	AccessToken  string
	RefreshToken string
	UserID       string
}

func loginTestUserWithSubject(t *testing.T, backend *fakeAuthBackend, subject string, displayName string) string {
	t.Helper()

	requestBody := []byte(fmt.Sprintf(`{
		"provider":"apple",
		"credential":{
			"devSubject":%q,
			"email":%q,
			"emailVerified":true,
			"displayName":%q
		},
		"device":{"platform":"ios"}
	}`, subject, subject+"@example.com", displayName))
	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodPost, "/auth/oauth/login", bytes.NewReader(requestBody))
	request.Header.Set("Content-Type", "application/json")

	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(recorder, request)

	if recorder.Code != http.StatusOK {
		t.Fatalf("expected login status %d, got %d with body %s", http.StatusOK, recorder.Code, recorder.Body.String())
	}

	var body struct {
		Tokens struct {
			AccessToken string `json:"accessToken"`
		} `json:"tokens"`
	}
	if err := json.NewDecoder(recorder.Body).Decode(&body); err != nil {
		t.Fatalf("decode login response: %v", err)
	}
	if body.Tokens.AccessToken == "" {
		t.Fatal("expected access token")
	}
	return body.Tokens.AccessToken
}

func loginTestUserSession(t *testing.T, backend *fakeAuthBackend, subject string, displayName string) testUserSession {
	t.Helper()

	requestBody := []byte(fmt.Sprintf(`{
		"provider":"apple",
		"credential":{
			"devSubject":%q,
			"email":%q,
			"emailVerified":true,
			"displayName":%q
		},
		"device":{"platform":"ios"}
	}`, subject, subject+"@example.com", displayName))
	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodPost, "/auth/oauth/login", bytes.NewReader(requestBody))
	request.Header.Set("Content-Type", "application/json")

	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(recorder, request)

	if recorder.Code != http.StatusOK {
		t.Fatalf("expected login status %d, got %d with body %s", http.StatusOK, recorder.Code, recorder.Body.String())
	}

	var body struct {
		User struct {
			ID string `json:"id"`
		} `json:"user"`
		Tokens struct {
			AccessToken  string `json:"accessToken"`
			RefreshToken string `json:"refreshToken"`
		} `json:"tokens"`
	}
	if err := json.NewDecoder(recorder.Body).Decode(&body); err != nil {
		t.Fatalf("decode login response: %v", err)
	}
	if body.Tokens.AccessToken == "" || body.Tokens.RefreshToken == "" || body.User.ID == "" {
		t.Fatalf("expected user and tokens, got %#v", body)
	}
	return testUserSession{AccessToken: body.Tokens.AccessToken, RefreshToken: body.Tokens.RefreshToken, UserID: body.User.ID}
}

func createTestTrip(t *testing.T, backend *fakeAuthBackend, accessToken string) string {
	t.Helper()

	requestBody := []byte(`{
		"name":"오사카 3박 4일",
		"startDate":"2026-07-10",
		"endDate":"2026-07-13",
		"defaultCurrency":"JPY",
		"defaultTravelMode":"transit",
		"destinations":[{
			"cityName":"오사카",
			"countryName":"일본",
			"countryCode":"JP",
			"displayName":"오사카, 일본",
			"latitude":34.6937,
			"longitude":135.5023,
			"radiusMeters":25000,
			"provider":"google",
			"providerPlaceId":"google-city-osaka"
		}]
	}`)
	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodPost, "/trips", bytes.NewReader(requestBody))
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("Authorization", "Bearer "+accessToken)

	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(recorder, request)

	if recorder.Code != http.StatusCreated {
		t.Fatalf("expected create trip status %d, got %d with body %s", http.StatusCreated, recorder.Code, recorder.Body.String())
	}

	var body struct {
		Trip struct {
			ID string `json:"id"`
		} `json:"trip"`
	}
	if err := json.NewDecoder(recorder.Body).Decode(&body); err != nil {
		t.Fatalf("decode create trip response: %v", err)
	}
	if body.Trip.ID == "" {
		t.Fatal("expected trip id")
	}
	return body.Trip.ID
}

func createTestTripInMeeting(t *testing.T, backend *fakeAuthBackend, accessToken string, meetingID string) string {
	t.Helper()
	requestBody := []byte(fmt.Sprintf(`{
		"name":"오사카 3박 4일",
		"startDate":"2026-07-10",
		"endDate":"2026-07-13",
		"defaultCurrency":"JPY",
		"defaultTravelMode":"transit",
		"meetingContext":{"mode":"existing","meetingId":%q},
		"destinations":[{"cityName":"오사카","countryName":"일본","countryCode":"JP","displayName":"오사카, 일본","latitude":34.6937,"longitude":135.5023,"radiusMeters":25000,"provider":"google","providerPlaceId":"google-city-osaka-meeting"}]
	}`, meetingID))
	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodPost, "/trips", bytes.NewReader(requestBody))
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("Authorization", "Bearer "+accessToken)

	NewRouterWithConfig(backend, Config{AuthTokenSecret: "test-secret", AllowDevOAuth: true}).ServeHTTP(recorder, request)
	if recorder.Code != http.StatusCreated {
		t.Fatalf("expected create trip in meeting status %d, got %d with body %s", http.StatusCreated, recorder.Code, recorder.Body.String())
	}
	var body struct {
		Trip struct {
			ID string `json:"id"`
		} `json:"trip"`
	}
	if err := json.NewDecoder(recorder.Body).Decode(&body); err != nil {
		t.Fatalf("decode create trip in meeting response: %v", err)
	}
	return body.Trip.ID
}

type createdScheduleItem struct {
	ID      string
	PlaceID string
}

func (b *fakeAuthBackend) addMeetingMemberForUser(t *testing.T, meetingID string, userID string, displayName string) string {
	t.Helper()
	b.nextMeetingMember++
	member := meetingdomain.MeetingMember{ID: testUUID(19000 + b.nextMeetingMember), MeetingID: meetingID, UserID: userID, Role: meetingdomain.RoleMember, DisplayName: displayName, JoinedAt: time.Date(2026, 8, 23, 9, b.nextMeetingMember, 0, 0, time.UTC)}
	b.meetingMembers[meetingID] = append(b.meetingMembers[meetingID], member)
	return member.ID
}

func (b *fakeAuthBackend) addTripMember(t *testing.T, tripID string, userID string, displayName string) string {
	t.Helper()
	participant := tripdomain.Participant{
		ID:          testUUID(9000 + len(b.participants[tripID])),
		TripID:      tripID,
		UserID:      userID,
		Role:        tripdomain.RoleMember,
		DisplayName: displayName,
		JoinedAt:    time.Date(2026, 6, 22, 10, 0, 0, 0, time.UTC),
	}
	b.participants[tripID] = append(b.participants[tripID], participant)
	return participant.ID
}

func createTestScheduleItem(t *testing.T, backend *fakeAuthBackend, _ string, tripID string, date string, body string) createdScheduleItem {
	t.Helper()

	var request struct {
		Name      string `json:"name"`
		Address   string `json:"address"`
		PlaceType string `json:"placeType"`
	}
	if err := json.NewDecoder(bytes.NewReader([]byte(body))).Decode(&request); err != nil {
		t.Fatalf("decode create schedule item fixture: %v", err)
	}
	item, err := backend.CreateManualScheduleItem(context.Background(), tripdomain.CreateManualScheduleItemRecord{
		TripID:    tripID,
		TripDayID: date,
		Name:      request.Name,
		Address:   request.Address,
		PlaceType: request.PlaceType,
	})
	if err != nil {
		t.Fatalf("create schedule item fixture: %v", err)
	}
	return createdScheduleItem{ID: item.ID, PlaceID: item.Place.ID}
}

func newFakeAuthBackend() *fakeAuthBackend {
	return &fakeAuthBackend{
		fakeReadiness:     fakeReadiness{schema: "initialized"},
		users:             map[string]auth.User{},
		identityUser:      map[string]string{},
		sessions:          map[string]auth.Session{},
		deletedUsers:      map[string]bool{},
		trips:             map[string]tripdomain.Trip{},
		participants:      map[string][]tripdomain.Participant{},
		tripPlaces:        map[string]tripdomain.TripPlaceSummary{},
		googleTripPlaces:  map[string]string{},
		placeBookmarks:    map[string]placedomain.TripPlaceBookmark{},
		dayLodgingPlaces:  map[string]tripdomain.TripPlaceSummary{},
		dayScheduleItems:  map[string][]tripdomain.ScheduleItem{},
		tripExpenses:      map[string][]tripdomain.DayExpenseListItem{},
		tripExpenseDetail: map[string]tripdomain.Expense{},
		dayExpenses:       map[string][]tripdomain.DayExpenseListItem{},
		tripInvites:       map[string]tripdomain.TripInvite{},
		pushTokens:        map[string]notification.PushToken{},
		notifications:     map[string][]notification.UserNotification{},
		flights:           map[string]flightdomain.FlightDetail{},
		personalDetails:   map[string]flightdomain.PersonalDetail{},
		meetings:          map[string]meetingdomain.Meeting{},
		meetingMembers:    map[string][]meetingdomain.MeetingMember{},
		meetingInvites:    map[string]meetingdomain.MeetingInvite{},
		events:            map[string]meetingdomain.Event{},
		eventParticipants: map[string][]meetingdomain.EventParticipant{},
		eventExpenses:     map[string][]tripdomain.Expense{},
	}
}

func (b *fakeAuthBackend) FindUserByIdentity(_ context.Context, provider auth.Provider, providerSubject string) (auth.User, bool, error) {
	userID, ok := b.identityUser[string(provider)+":"+providerSubject]
	if !ok || b.deletedUsers[userID] {
		return auth.User{}, false, nil
	}
	return b.users[userID], true, nil
}

func (b *fakeAuthBackend) FindUserByVerifiedEmail(context.Context, string) (auth.User, bool, error) {
	return auth.User{}, false, nil
}

func (b *fakeAuthBackend) CreateUserWithIdentity(_ context.Context, user auth.User, identity auth.Identity) (auth.User, error) {
	b.nextUser++
	user.ID = fmt.Sprintf("user-%d", b.nextUser)
	b.users[user.ID] = user
	b.identityUser[string(identity.Provider)+":"+identity.ProviderSubject] = user.ID
	return user, nil
}

func (b *fakeAuthBackend) CreateIdentity(_ context.Context, userID string, identity auth.Identity) (auth.Identity, error) {
	identity.UserID = userID
	return identity, nil
}

func (b *fakeAuthBackend) CreateSession(_ context.Context, userID string, refreshTokenHash string, refreshTokenExpiresAt time.Time, _ auth.Device) (auth.Session, error) {
	b.nextSession++
	session := auth.Session{ID: fmt.Sprintf("session-%d", b.nextSession), UserID: userID, RefreshTokenHash: refreshTokenHash, RefreshTokenExpiresAt: refreshTokenExpiresAt}
	b.sessions[session.ID] = session
	return session, nil
}

func (b *fakeAuthBackend) FindSessionByRefreshTokenHash(_ context.Context, refreshTokenHash string) (auth.Session, bool, error) {
	for _, session := range b.sessions {
		if session.RefreshTokenHash == refreshTokenHash && !b.deletedUsers[session.UserID] {
			return session, true, nil
		}
	}
	return auth.Session{}, false, nil
}

func (b *fakeAuthBackend) GetSession(_ context.Context, sessionID string) (auth.Session, bool, error) {
	session, ok := b.sessions[sessionID]
	if !ok || b.deletedUsers[session.UserID] {
		return auth.Session{}, false, nil
	}
	return session, true, nil
}

func (b *fakeAuthBackend) RotateSessionRefreshToken(_ context.Context, sessionID string, refreshTokenHash string, refreshTokenExpiresAt time.Time) (auth.Session, error) {
	session := b.sessions[sessionID]
	session.RefreshTokenHash = refreshTokenHash
	session.RefreshTokenExpiresAt = refreshTokenExpiresAt
	b.sessions[sessionID] = session
	return session, nil
}

func (b *fakeAuthBackend) RevokeSession(_ context.Context, sessionID string) error {
	session := b.sessions[sessionID]
	now := time.Now()
	session.RevokedAt = &now
	b.sessions[sessionID] = session
	return nil
}

func (b *fakeAuthBackend) UpdateUserDisplayName(_ context.Context, userID string, displayName string) (auth.User, bool, error) {
	user, ok := b.users[userID]
	if !ok || b.deletedUsers[userID] {
		return auth.User{}, false, nil
	}
	user.DisplayName = displayName
	b.users[userID] = user
	return user, true, nil
}

func (b *fakeAuthBackend) GetUser(_ context.Context, userID string) (auth.User, bool, error) {
	user, ok := b.users[userID]
	if !ok || b.deletedUsers[userID] {
		return auth.User{}, false, nil
	}
	return user, true, nil
}

func (b *fakeAuthBackend) ListProviders(_ context.Context, userID string) ([]auth.Provider, error) {
	if b.deletedUsers[userID] {
		return nil, nil
	}
	return []auth.Provider{auth.ProviderApple}, nil
}

func (b *fakeAuthBackend) DeleteAccount(_ context.Context, userID string, _ time.Time) error {
	user, ok := b.users[userID]
	if !ok || b.deletedUsers[userID] {
		return auth.ErrUnauthorized
	}

	for key, identityUserID := range b.identityUser {
		if identityUserID == userID {
			delete(b.identityUser, key)
		}
	}
	for sessionID, session := range b.sessions {
		if session.UserID == userID {
			delete(b.sessions, sessionID)
		}
	}
	user.DisplayName = "탈퇴한 사용자"
	user.Email = nil
	user.EmailVerified = false
	user.AvatarURL = nil
	b.users[userID] = user
	b.deletedUsers[userID] = true
	return nil
}

func (b *fakeAuthBackend) RegisterPushToken(_ context.Context, userID string, input notification.RegisterPushTokenInput) (notification.PushToken, error) {
	key := userID + ":" + input.InstallationID
	token := notification.PushToken{InstallationID: input.InstallationID, Platform: input.Platform, Status: notification.PushTokenStatusActive, LastRegisteredAt: time.Date(2026, 7, 19, 10, 0, 0, 0, time.UTC)}
	b.pushTokens[key] = token
	return token, nil
}

func (b *fakeAuthBackend) RevokePushToken(_ context.Context, userID string, installationID string) error {
	delete(b.pushTokens, userID+":"+installationID)
	return nil
}

func (b *fakeAuthBackend) ListNotifications(_ context.Context, userID string, input notification.ListNotificationsInput) (notification.ListNotificationsResult, error) {
	items := append([]notification.UserNotification(nil), b.notifications[userID]...)
	if input.Limit > 0 && len(items) > input.Limit {
		items = items[:input.Limit]
	}
	return notification.ListNotificationsResult{Notifications: items}, nil
}

func (b *fakeAuthBackend) MarkNotificationRead(_ context.Context, userID string, notificationID string) (notification.UserNotification, error) {
	items := b.notifications[userID]
	for _, item := range items {
		if item.ID == notificationID {
			if item.ReadAt == nil {
				now := time.Date(2026, 7, 19, 10, 0, 0, 0, time.UTC)
				item.ReadAt = &now
			}
			return item, nil
		}
	}
	return notification.UserNotification{}, notification.ErrNotFound
}

func (b *fakeAuthBackend) GetMeetingCreator(_ context.Context, userID string) (meetingdomain.Creator, bool, error) {
	user, ok := b.users[userID]
	if !ok || b.deletedUsers[userID] {
		return meetingdomain.Creator{}, false, nil
	}
	return meetingdomain.Creator{ID: user.ID, DisplayName: user.DisplayName}, true, nil
}

func (b *fakeAuthBackend) CreateMeetingWithOwner(_ context.Context, record meetingdomain.CreateMeetingRecord) (meetingdomain.CreateMeetingResult, error) {
	b.nextMeeting++
	b.nextMeetingMember++
	now := time.Date(2026, 8, 22, 9, 0, 0, 0, time.UTC)
	meetingID := testUUID(8000 + b.nextMeeting)
	memberID := testUUID(9000 + b.nextMeetingMember)
	created := meetingdomain.Meeting{ID: meetingID, Name: record.Name, Visibility: record.Visibility, CreatedBy: record.CreatedBy, CreatedAt: now, UpdatedAt: now}
	owner := meetingdomain.MeetingMember{ID: memberID, MeetingID: meetingID, UserID: record.CreatedBy, Role: meetingdomain.RoleOwner, DisplayName: record.OwnerDisplayName, JoinedAt: now}
	b.meetings[meetingID] = created
	b.meetingMembers[meetingID] = append(b.meetingMembers[meetingID], owner)
	return meetingdomain.CreateMeetingResult{Meeting: created, OwnerMember: owner}, nil
}

func (b *fakeAuthBackend) ListSavedMeetingsByMemberUser(_ context.Context, userID string) ([]meetingdomain.MeetingListItem, error) {
	items := []meetingdomain.MeetingListItem{}
	for meetingID, members := range b.meetingMembers {
		meeting := b.meetings[meetingID]
		if meeting.Visibility != meetingdomain.MeetingVisibilitySaved {
			continue
		}
		for _, member := range members {
			if member.UserID == userID {
				items = append(items, meetingdomain.MeetingListItem{ID: meeting.ID, Name: meeting.Name, Visibility: meeting.Visibility, MemberCount: len(members), MyRole: member.Role, CreatedAt: meeting.CreatedAt, UpdatedAt: meeting.UpdatedAt})
				break
			}
		}
	}
	sort.Slice(items, func(i, j int) bool { return items[i].CreatedAt.Before(items[j].CreatedAt) })
	return items, nil
}

func (b *fakeAuthBackend) GetSavedMeetingForMember(_ context.Context, meetingID string, userID string) (meetingdomain.Meeting, bool, error) {
	meeting, ok := b.meetings[meetingID]
	if !ok || meeting.Visibility != meetingdomain.MeetingVisibilitySaved {
		return meetingdomain.Meeting{}, false, nil
	}
	for _, member := range b.meetingMembers[meetingID] {
		if member.UserID == userID {
			return meeting, true, nil
		}
	}
	return meetingdomain.Meeting{}, false, nil
}

func (b *fakeAuthBackend) GetMeetingDetailForMember(_ context.Context, meetingID string, userID string) (meetingdomain.MeetingDetailResult, bool, error) {
	meeting, ok := b.meetings[meetingID]
	if !ok || meeting.Visibility != meetingdomain.MeetingVisibilitySaved {
		return meetingdomain.MeetingDetailResult{}, false, nil
	}
	isMember := false
	for _, member := range b.meetingMembers[meetingID] {
		if member.UserID == userID {
			isMember = true
			break
		}
	}
	if !isMember {
		return meetingdomain.MeetingDetailResult{}, false, nil
	}
	events := []meetingdomain.Event{}
	for _, event := range b.events {
		if event.MeetingID == meetingID {
			events = append(events, event)
		}
	}
	sort.Slice(events, func(i, j int) bool {
		if events[i].StartDate != events[j].StartDate {
			return events[i].StartDate < events[j].StartDate
		}
		return events[i].ID < events[j].ID
	})
	members := append([]meetingdomain.MeetingMember(nil), b.meetingMembers[meetingID]...)
	sort.Slice(members, func(i, j int) bool {
		if members[i].Role != members[j].Role {
			return members[i].Role == meetingdomain.RoleOwner
		}
		if !members[i].JoinedAt.Equal(members[j].JoinedAt) {
			return members[i].JoinedAt.Before(members[j].JoinedAt)
		}
		return members[i].ID < members[j].ID
	})
	return meetingdomain.MeetingDetailResult{Meeting: meeting, Members: members, Events: events}, true, nil
}

func (b *fakeAuthBackend) CreateEventWithMeeting(_ context.Context, record meetingdomain.CreateEventRecord) (meetingdomain.CreateEventResult, error) {
	meetingID := record.ExistingMeetingID
	var eventMeeting meetingdomain.Meeting
	var selectedMembers []meetingdomain.MeetingMember
	if meetingID == "" {
		result, err := b.CreateMeetingWithOwner(context.Background(), meetingdomain.CreateMeetingRecord{Name: record.NewMeetingName, Visibility: record.MeetingVisibility, CreatedBy: record.CreatedBy, OwnerDisplayName: record.OwnerDisplayName})
		if err != nil {
			return meetingdomain.CreateEventResult{}, err
		}
		eventMeeting = result.Meeting
		meetingID = eventMeeting.ID
		selectedMembers = []meetingdomain.MeetingMember{result.OwnerMember}
	} else {
		eventMeeting = b.meetings[meetingID]
		members := append([]meetingdomain.MeetingMember(nil), b.meetingMembers[meetingID]...)
		if record.ParticipantMemberIDs == nil {
			selectedMembers = members
		} else {
			membersByID := make(map[string]meetingdomain.MeetingMember, len(members))
			for _, member := range members {
				membersByID[member.ID] = member
			}
			for _, memberID := range record.ParticipantMemberIDs {
				if member, ok := membersByID[memberID]; ok {
					selectedMembers = append(selectedMembers, member)
				}
			}
		}
	}

	b.nextEvent++
	now := time.Date(2026, 8, 22, 10, 0, 0, 0, time.UTC)
	eventID := testUUID(10000 + b.nextEvent)
	event := meetingdomain.Event{
		ID:                eventID,
		MeetingID:         meetingID,
		MeetingName:       eventMeeting.Name,
		MeetingVisibility: eventMeeting.Visibility,
		EventType:         record.EventType,
		Title:             record.Title,
		StartDate:         record.StartDate.Format("2006-01-02"),
		EndDate:           record.EndDate.Format("2006-01-02"),
		StartTime:         record.StartTime,
		PlaceName:         record.PlaceName,
		PlaceAddress:      record.PlaceAddress,
		Category:          record.Category,
		DefaultCurrency:   record.DefaultCurrency,
		Status:            record.Status,
		CreatedBy:         record.CreatedBy,
		CreatedAt:         now,
		UpdatedAt:         now,
	}
	b.events[eventID] = event

	var ownerParticipant meetingdomain.EventParticipant
	for _, member := range selectedMembers {
		b.nextEventMember++
		memberID := member.ID
		role := meetingdomain.RoleMember
		if member.UserID == record.CreatedBy {
			role = meetingdomain.RoleOwner
		}
		participant := meetingdomain.EventParticipant{ID: testUUID(11000 + b.nextEventMember), EventID: eventID, MeetingMemberID: &memberID, UserID: member.UserID, Role: role, DisplayName: member.DisplayName, JoinedAt: now}
		if member.UserID == record.CreatedBy {
			ownerParticipant = participant
		}
		b.eventParticipants[eventID] = append(b.eventParticipants[eventID], participant)
	}
	return meetingdomain.CreateEventResult{Meeting: eventMeeting, Event: event, OwnerParticipant: ownerParticipant}, nil
}

func (b *fakeAuthBackend) GetEventForParticipant(_ context.Context, eventID string, userID string) (meetingdomain.EventDetailResult, bool, error) {
	event, ok := b.events[eventID]
	if !ok {
		return meetingdomain.EventDetailResult{}, false, nil
	}
	participants := append([]meetingdomain.EventParticipant(nil), b.eventParticipants[eventID]...)
	for _, participant := range participants {
		if participant.UserID == userID {
			meeting := b.meetings[event.MeetingID]
			return meetingdomain.EventDetailResult{Meeting: meeting, Event: event, Participants: participants}, true, nil
		}
	}
	return meetingdomain.EventDetailResult{}, false, nil
}

func (b *fakeAuthBackend) CreateOrReturnMeetingInvite(_ context.Context, record meetingdomain.CreateMeetingInviteRecord) (meetingdomain.CreateMeetingInviteResult, error) {
	meeting, ok := b.meetings[record.MeetingID]
	if !ok || meeting.Visibility != meetingdomain.MeetingVisibilitySaved {
		return meetingdomain.CreateMeetingInviteResult{}, meetingdomain.ErrNotFound
	}
	isOwner := false
	for _, member := range b.meetingMembers[record.MeetingID] {
		if member.UserID == record.CreatedBy && member.Role == meetingdomain.RoleOwner {
			isOwner = true
			break
		}
	}
	if !isOwner {
		return meetingdomain.CreateMeetingInviteResult{}, meetingdomain.ErrForbidden
	}
	if current, ok := b.meetingInvites[record.MeetingID]; ok && current.ExpiresAt.After(record.Now) {
		return meetingdomain.CreateMeetingInviteResult{Invite: current, Created: false}, nil
	}
	for _, invite := range b.meetingInvites {
		if invite.Token == record.Token {
			return meetingdomain.CreateMeetingInviteResult{}, meetingdomain.ErrConflict
		}
	}
	for _, invite := range b.tripInvites {
		if invite.Token == record.Token {
			return meetingdomain.CreateMeetingInviteResult{}, meetingdomain.ErrConflict
		}
	}
	b.nextInvite++
	invite := meetingdomain.MeetingInvite{ID: testUUID(14000 + b.nextInvite), MeetingID: record.MeetingID, Token: record.Token, ExpiresAt: record.ExpiresAt, CreatedAt: record.Now, CreatedBy: record.CreatedBy}
	b.meetingInvites[record.MeetingID] = invite
	return meetingdomain.CreateMeetingInviteResult{Invite: invite, Created: true}, nil
}

func (b *fakeAuthBackend) AcceptMeetingInvite(_ context.Context, record meetingdomain.AcceptMeetingInviteRecord) (meetingdomain.AcceptMeetingInviteResult, error) {
	var found meetingdomain.MeetingInvite
	for _, invite := range b.meetingInvites {
		if invite.Token == record.Token {
			found = invite
			break
		}
	}
	if found.ID == "" {
		return meetingdomain.AcceptMeetingInviteResult{}, meetingdomain.ErrInviteNotFound
	}
	if !found.ExpiresAt.After(record.Now) {
		return meetingdomain.AcceptMeetingInviteResult{}, meetingdomain.ErrInviteExpired
	}
	meeting := b.meetings[found.MeetingID]
	if meeting.Visibility != meetingdomain.MeetingVisibilitySaved {
		return meetingdomain.AcceptMeetingInviteResult{}, meetingdomain.ErrInviteNotFound
	}
	for _, member := range b.meetingMembers[found.MeetingID] {
		if member.UserID == record.UserID {
			return meetingdomain.AcceptMeetingInviteResult{MeetingID: found.MeetingID, MeetingName: meeting.Name, Role: member.Role, AlreadyAccepted: true}, nil
		}
	}
	user, ok := b.users[record.UserID]
	if !ok {
		return meetingdomain.AcceptMeetingInviteResult{}, meetingdomain.ErrUnauthorized
	}
	b.nextMeetingMember++
	member := meetingdomain.MeetingMember{ID: testUUID(9000 + b.nextMeetingMember), MeetingID: found.MeetingID, UserID: record.UserID, Role: meetingdomain.RoleMember, DisplayName: tripdomain.NormalizeParticipantDisplayName(user.DisplayName), JoinedAt: record.Now}
	b.meetingMembers[found.MeetingID] = append(b.meetingMembers[found.MeetingID], member)
	return meetingdomain.AcceptMeetingInviteResult{MeetingID: found.MeetingID, MeetingName: meeting.Name, Role: member.Role, AlreadyAccepted: false}, nil
}

func (b *fakeAuthBackend) DeleteMeetingMember(_ context.Context, meetingID string, memberID string) (bool, error) {
	members := b.meetingMembers[meetingID]
	for index, member := range members {
		if member.ID != memberID {
			continue
		}
		b.meetingMembers[meetingID] = append(members[:index], members[index+1:]...)
		for eventID, participants := range b.eventParticipants {
			for participantIndex := range participants {
				if participants[participantIndex].MeetingMemberID != nil && *participants[participantIndex].MeetingMemberID == memberID {
					b.eventParticipants[eventID][participantIndex].MeetingMemberID = nil
				}
			}
		}
		return true, nil
	}
	return false, nil
}

func (b *fakeAuthBackend) GetCreator(_ context.Context, userID string) (tripdomain.Creator, bool, error) {
	user, ok := b.users[userID]
	if !ok {
		return tripdomain.Creator{}, false, nil
	}
	return tripdomain.Creator{ID: user.ID, DisplayName: user.DisplayName}, true, nil
}

func (b *fakeAuthBackend) CreateTripWithOwner(_ context.Context, record tripdomain.CreateRecord) (tripdomain.CreateResult, error) {
	b.nextTrip++
	now := time.Date(2026, 6, 21, 15, 0, 0, 0, time.UTC)
	tripID := testUUID(b.nextTrip)
	participantID := testUUID(1000 + b.nextTrip)
	destinations := make([]tripdomain.TripDestination, 0, len(record.Destinations))
	for index, destination := range record.Destinations {
		destinations = append(destinations, tripdomain.TripDestination{
			ID:              testUUID(3000 + b.nextTrip*10 + index),
			TripID:          tripID,
			CityName:        destination.CityName,
			CountryName:     destination.CountryName,
			CountryCode:     destination.CountryCode,
			DisplayName:     destination.DisplayName,
			Latitude:        destination.Latitude,
			Longitude:       destination.Longitude,
			RadiusMeters:    destination.RadiusMeters,
			Provider:        destination.Provider,
			ProviderPlaceID: destination.ProviderPlaceID,
			SortOrder:       destination.SortOrder,
		})
	}
	meetingID := testUUID(13000 + b.nextTrip)
	meetingName := record.Name
	meetingVisibility := meetingdomain.MeetingVisibilityOneOff
	if record.MeetingContext.Mode == tripdomain.MeetingContextModeExisting {
		meetingID = record.MeetingContext.MeetingID
		meetingName = "기존 모임"
		meetingVisibility = meetingdomain.MeetingVisibilitySaved
	} else if record.MeetingContext.Mode == tripdomain.MeetingContextModeNewSaved {
		meetingVisibility = meetingdomain.MeetingVisibilitySaved
		if strings.TrimSpace(record.MeetingContext.MeetingName) != "" {
			meetingName = strings.TrimSpace(record.MeetingContext.MeetingName)
		}
	}
	createdTrip := tripdomain.Trip{
		ID:                tripID,
		Name:              record.Name,
		StartDate:         record.StartDate.Format("2006-01-02"),
		EndDate:           record.EndDate.Format("2006-01-02"),
		DefaultCurrency:   record.DefaultCurrency,
		DefaultTravelMode: record.DefaultTravelMode,
		CreatedBy:         record.CreatedBy,
		CreatedAt:         now,
		UpdatedAt:         now,
		EventContext: &tripdomain.TripEventContext{
			EventID:           testUUID(12000 + b.nextTrip),
			MeetingID:         meetingID,
			MeetingName:       meetingName,
			MeetingVisibility: meetingVisibility,
		},
		Destinations: destinations,
	}
	owner := tripdomain.Participant{
		ID:          participantID,
		TripID:      tripID,
		UserID:      record.CreatedBy,
		Role:        tripdomain.RoleOwner,
		DisplayName: record.OwnerDisplayName,
		JoinedAt:    now,
	}
	if _, ok := b.meetings[meetingID]; !ok {
		b.meetings[meetingID] = meetingdomain.Meeting{ID: meetingID, Name: meetingName, Visibility: meetingVisibility, CreatedBy: record.CreatedBy, CreatedAt: now, UpdatedAt: now}
	}
	ownerMemberExists := false
	for _, member := range b.meetingMembers[meetingID] {
		if member.UserID == record.CreatedBy {
			ownerMemberExists = true
			break
		}
	}
	if !ownerMemberExists {
		b.nextMeetingMember++
		b.meetingMembers[meetingID] = append(b.meetingMembers[meetingID], meetingdomain.MeetingMember{ID: testUUID(16000 + b.nextMeetingMember), MeetingID: meetingID, UserID: record.CreatedBy, Role: meetingdomain.RoleOwner, DisplayName: record.OwnerDisplayName, JoinedAt: now})
	}
	participants := []tripdomain.Participant{owner}
	selectedMembers, err := b.selectedMeetingMembersForTrip(record.CreatedBy, meetingID, record.MeetingContext.ParticipantMemberIDs)
	if err != nil {
		return tripdomain.CreateResult{}, err
	}
	for index, member := range selectedMembers {
		if member.UserID == record.CreatedBy {
			continue
		}
		participants = append(participants, tripdomain.Participant{
			ID:          testUUID(15000 + b.nextTrip*10 + index),
			TripID:      tripID,
			UserID:      member.UserID,
			Role:        tripdomain.RoleMember,
			DisplayName: member.DisplayName,
			JoinedAt:    now.Add(time.Duration(index+1) * time.Minute),
		})
	}
	b.trips[tripID] = createdTrip
	b.participants[tripID] = participants
	b.events[createdTrip.EventContext.EventID] = meetingdomain.Event{
		ID:                createdTrip.EventContext.EventID,
		MeetingID:         meetingID,
		MeetingName:       meetingName,
		MeetingVisibility: meetingVisibility,
		EventType:         meetingdomain.EventTypeTrip,
		Title:             createdTrip.Name,
		StartDate:         createdTrip.StartDate,
		EndDate:           createdTrip.EndDate,
		DefaultCurrency:   createdTrip.DefaultCurrency,
		Status:            meetingdomain.EventStatusPlanned,
		TripID:            &tripID,
		CreatedBy:         record.CreatedBy,
		CreatedAt:         now,
		UpdatedAt:         now,
	}
	meetingMemberByUserID := map[string]meetingdomain.MeetingMember{}
	for _, member := range b.meetingMembers[meetingID] {
		meetingMemberByUserID[member.UserID] = member
	}
	eventParticipants := []meetingdomain.EventParticipant{}
	for index, participant := range participants {
		var meetingMemberID *string
		if member, ok := meetingMemberByUserID[participant.UserID]; ok {
			memberID := member.ID
			meetingMemberID = &memberID
		}
		eventParticipants = append(eventParticipants, meetingdomain.EventParticipant{ID: testUUID(17000 + b.nextTrip*10 + index), EventID: createdTrip.EventContext.EventID, MeetingMemberID: meetingMemberID, UserID: participant.UserID, Role: participant.Role, DisplayName: participant.DisplayName, JoinedAt: participant.JoinedAt})
	}
	b.eventParticipants[createdTrip.EventContext.EventID] = eventParticipants

	return tripdomain.CreateResult{
		Trip:             createdTrip,
		OwnerParticipant: owner,
	}, nil
}

func (b *fakeAuthBackend) GetTripByID(_ context.Context, tripID string) (tripdomain.Trip, bool, error) {
	foundTrip, ok := b.trips[tripID]
	return foundTrip, ok, nil
}

func (b *fakeAuthBackend) ListActiveTripDaysByTrip(_ context.Context, tripID string) ([]tripdomain.TripDay, error) {
	tripRecord, ok := b.trips[tripID]
	if !ok {
		return []tripdomain.TripDay{}, nil
	}
	startDate, _ := time.Parse("2006-01-02", tripRecord.StartDate)
	endDate, _ := time.Parse("2006-01-02", tripRecord.EndDate)
	days := []tripdomain.TripDay{}
	for current, order := startDate, 1; !current.After(endDate); current, order = current.AddDate(0, 0, 1), order+1 {
		date := current.Format("2006-01-02")
		day := tripdomain.TripDay{ID: date, Date: date, DayOrder: order}
		if lodging, ok := b.dayLodgingPlaces[tripID+":"+date]; ok {
			day.LodgingPlace = &lodging
		}
		days = append(days, day)
	}
	return days, nil
}

func (b *fakeAuthBackend) GetActiveTripDayByTripAndID(_ context.Context, tripID string, tripDayID string) (tripdomain.TripDay, bool, error) {
	days, _ := b.ListActiveTripDaysByTrip(context.Background(), tripID)
	for _, day := range days {
		if day.ID == tripDayID || day.Date == tripDayID {
			return day, true, nil
		}
	}
	return tripdomain.TripDay{}, false, nil
}

func (b *fakeAuthBackend) IsTripParticipant(_ context.Context, tripID string, userID string) (bool, error) {
	for _, participant := range b.participants[tripID] {
		if participant.UserID == userID {
			return true, nil
		}
	}
	return false, nil
}

func (b *fakeAuthBackend) IsTripOwner(_ context.Context, tripID string, userID string) (bool, error) {
	for _, participant := range b.participants[tripID] {
		if participant.UserID == userID && participant.Role == tripdomain.RoleOwner {
			return true, nil
		}
	}
	return false, nil
}

func (b *fakeAuthBackend) UpdateTripBasicInfo(_ context.Context, record tripdomain.UpdateRecord) (tripdomain.Trip, error) {
	updatedTrip := b.trips[record.ID]
	updatedTrip.Name = record.Name
	updatedTrip.StartDate = record.StartDate.Format("2006-01-02")
	updatedTrip.EndDate = record.EndDate.Format("2006-01-02")
	updatedTrip.DefaultCurrency = record.DefaultCurrency
	updatedTrip.DefaultTravelMode = record.DefaultTravelMode
	updatedTrip.UpdatedAt = updatedTrip.UpdatedAt.Add(time.Hour)
	b.trips[record.ID] = updatedTrip
	return updatedTrip, nil
}

func (b *fakeAuthBackend) DeleteTripByID(_ context.Context, tripID string) (bool, error) {
	if _, ok := b.trips[tripID]; !ok {
		return false, nil
	}
	delete(b.trips, tripID)
	delete(b.participants, tripID)
	delete(b.tripInvites, tripID)
	return true, nil
}

func (b *fakeAuthBackend) DeleteTripMemberParticipant(_ context.Context, tripID string, participantID string) (bool, error) {
	participants := b.participants[tripID]
	for index, participant := range participants {
		if participant.ID != participantID || participant.Role != tripdomain.RoleMember {
			continue
		}
		b.participants[tripID] = append(participants[:index], participants[index+1:]...)
		return true, nil
	}
	return false, nil
}

func (b *fakeAuthBackend) ReplaceTripParticipants(_ context.Context, record tripdomain.ReplaceParticipantsRecord) (tripdomain.ReplaceParticipantsResult, error) {
	tripRecord, ok := b.trips[record.TripID]
	if !ok {
		return tripdomain.ReplaceParticipantsResult{}, tripdomain.ErrNotFound
	}
	if tripRecord.EventContext == nil || tripRecord.EventContext.MeetingVisibility != meetingdomain.MeetingVisibilitySaved {
		return tripdomain.ReplaceParticipantsResult{}, tripdomain.ErrConflict
	}
	selectedMembers, err := b.selectedMeetingMembersForTrip(record.RequestedBy, tripRecord.EventContext.MeetingID, record.ParticipantMemberIDs)
	if err != nil {
		return tripdomain.ReplaceParticipantsResult{}, err
	}

	selectedUserIDs := map[string]meetingdomain.MeetingMember{}
	for _, member := range selectedMembers {
		selectedUserIDs[member.UserID] = member
	}
	currentMeetingUserIDs := map[string]struct{}{}
	for _, member := range b.meetingMembers[tripRecord.EventContext.MeetingID] {
		currentMeetingUserIDs[member.UserID] = struct{}{}
	}

	participants := append([]tripdomain.Participant(nil), b.participants[record.TripID]...)
	kept := make([]tripdomain.Participant, 0, len(participants)+len(selectedMembers))
	currentByUserID := map[string]tripdomain.Participant{}
	for _, participant := range participants {
		currentByUserID[participant.UserID] = participant
		if _, isCurrentMeetingMember := currentMeetingUserIDs[participant.UserID]; !isCurrentMeetingMember {
			kept = append(kept, participant)
			continue
		}
		if _, selected := selectedUserIDs[participant.UserID]; selected {
			kept = append(kept, participant)
			continue
		}
		if participant.Role == tripdomain.RoleOwner {
			return tripdomain.ReplaceParticipantsResult{}, tripdomain.ErrConflict
		}
	}
	for index, member := range selectedMembers {
		if _, ok := currentByUserID[member.UserID]; ok {
			continue
		}
		role := tripdomain.RoleMember
		if member.UserID == record.RequestedBy {
			role = tripdomain.RoleOwner
		}
		kept = append(kept, tripdomain.Participant{ID: testUUID(17000 + len(kept) + index), TripID: record.TripID, UserID: member.UserID, Role: role, DisplayName: member.DisplayName, JoinedAt: time.Date(2026, 6, 21, 16, index, 0, 0, time.UTC)})
	}
	b.participants[record.TripID] = kept
	items, err := b.ListTripParticipants(context.Background(), record.TripID)
	if err != nil {
		return tripdomain.ReplaceParticipantsResult{}, err
	}
	var currentUserParticipantID *string
	for _, item := range items {
		if item.UserID == record.RequestedBy {
			participantID := item.ParticipantID
			currentUserParticipantID = &participantID
			break
		}
	}
	return tripdomain.ReplaceParticipantsResult{CurrentUserParticipantID: currentUserParticipantID, Participants: items}, nil
}

func (b *fakeAuthBackend) PromoteTripMeeting(_ context.Context, record tripdomain.PromoteMeetingRecord) (tripdomain.PromoteMeetingResult, error) {
	tripRecord, ok := b.trips[record.TripID]
	if !ok {
		return tripdomain.PromoteMeetingResult{}, tripdomain.ErrNotFound
	}
	if tripRecord.EventContext == nil || tripRecord.EventContext.MeetingVisibility != meetingdomain.MeetingVisibilityOneOff {
		return tripdomain.PromoteMeetingResult{}, tripdomain.ErrConflict
	}
	meetingRecord, ok := b.meetings[tripRecord.EventContext.MeetingID]
	if !ok || meetingRecord.Visibility != meetingdomain.MeetingVisibilityOneOff {
		return tripdomain.PromoteMeetingResult{}, tripdomain.ErrConflict
	}
	now := time.Date(2026, 8, 23, 10, 0, 0, 0, time.UTC)
	meetingRecord.Name = record.MeetingName
	meetingRecord.Visibility = meetingdomain.MeetingVisibilitySaved
	meetingRecord.UpdatedAt = now
	b.meetings[meetingRecord.ID] = meetingRecord

	tripRecord.EventContext.MeetingName = record.MeetingName
	tripRecord.EventContext.MeetingVisibility = meetingdomain.MeetingVisibilitySaved
	tripRecord.UpdatedAt = now
	b.trips[record.TripID] = tripRecord

	if eventRecord, ok := b.events[tripRecord.EventContext.EventID]; ok {
		eventRecord.MeetingName = record.MeetingName
		eventRecord.MeetingVisibility = meetingdomain.MeetingVisibilitySaved
		eventRecord.UpdatedAt = now
		b.events[eventRecord.ID] = eventRecord
	}

	return tripdomain.PromoteMeetingResult{
		Trip: tripRecord,
		Meeting: tripdomain.PromotedMeeting{
			ID:         meetingRecord.ID,
			Name:       meetingRecord.Name,
			Visibility: meetingRecord.Visibility,
			CreatedBy:  meetingRecord.CreatedBy,
			CreatedAt:  meetingRecord.CreatedAt,
			UpdatedAt:  meetingRecord.UpdatedAt,
		},
	}, nil
}

func (b *fakeAuthBackend) selectedMeetingMembersForTrip(requiredUserID string, meetingID string, selectedMemberIDs []string) ([]meetingdomain.MeetingMember, error) {
	members := b.meetingMembers[meetingID]
	if selectedMemberIDs == nil {
		if len(members) == 0 {
			return []meetingdomain.MeetingMember{{ID: testUUID(18001), MeetingID: meetingID, UserID: requiredUserID, Role: meetingdomain.RoleOwner, DisplayName: b.users[requiredUserID].DisplayName}}, nil
		}
		return append([]meetingdomain.MeetingMember(nil), members...), nil
	}
	membersByID := map[string]meetingdomain.MeetingMember{}
	var requiredMemberID string
	for _, member := range members {
		membersByID[member.ID] = member
		if member.UserID == requiredUserID {
			requiredMemberID = member.ID
		}
	}
	selectedIDSet := map[string]struct{}{}
	selected := make([]meetingdomain.MeetingMember, 0, len(selectedMemberIDs))
	for _, memberID := range selectedMemberIDs {
		member, ok := membersByID[memberID]
		if !ok {
			return nil, tripdomain.ErrValidation
		}
		selectedIDSet[memberID] = struct{}{}
		selected = append(selected, member)
	}
	if requiredMemberID != "" {
		if _, ok := selectedIDSet[requiredMemberID]; !ok {
			return nil, tripdomain.ErrConflict
		}
	}
	return selected, nil
}

func (b *fakeAuthBackend) CreateOrReturnTripInvite(_ context.Context, record tripdomain.CreateTripInviteRecord) (tripdomain.CreateTripInviteResult, error) {
	if _, ok := b.trips[record.TripID]; !ok {
		return tripdomain.CreateTripInviteResult{}, tripdomain.ErrNotFound
	}
	if current, ok := b.tripInvites[record.TripID]; ok && current.ExpiresAt.After(record.Now) {
		return tripdomain.CreateTripInviteResult{Invite: current, Created: false}, nil
	}
	b.nextInvite++
	invite := tripdomain.TripInvite{
		ID:        testUUID(4000 + b.nextInvite),
		TripID:    record.TripID,
		Token:     record.Token,
		ExpiresAt: record.ExpiresAt,
		CreatedAt: record.Now,
		CreatedBy: record.CreatedBy,
	}
	b.tripInvites[record.TripID] = invite
	return tripdomain.CreateTripInviteResult{Invite: invite, Created: true}, nil
}

func (b *fakeAuthBackend) AcceptTripInvite(_ context.Context, record tripdomain.AcceptTripInviteRecord) (tripdomain.AcceptTripInviteResult, error) {
	var foundInvite tripdomain.TripInvite
	for _, invite := range b.tripInvites {
		if invite.Token == record.Token {
			foundInvite = invite
			break
		}
	}
	if foundInvite.ID == "" {
		return tripdomain.AcceptTripInviteResult{}, tripdomain.ErrInviteNotFound
	}
	if !foundInvite.ExpiresAt.After(record.Now) {
		return tripdomain.AcceptTripInviteResult{}, tripdomain.ErrInviteExpired
	}
	foundTrip, ok := b.trips[foundInvite.TripID]
	if !ok {
		return tripdomain.AcceptTripInviteResult{}, tripdomain.ErrInviteNotFound
	}
	for _, participant := range b.participants[foundInvite.TripID] {
		if participant.UserID == record.UserID {
			return tripdomain.AcceptTripInviteResult{TripID: foundInvite.TripID, TripName: foundTrip.Name, Role: participant.Role, AlreadyAccepted: true}, nil
		}
	}
	user, ok := b.users[record.UserID]
	if !ok {
		return tripdomain.AcceptTripInviteResult{}, tripdomain.ErrUnauthorized
	}
	b.nextInvite++
	displayName := tripdomain.NormalizeParticipantDisplayName(user.DisplayName)
	participant := tripdomain.Participant{
		ID:          testUUID(7000 + b.nextInvite),
		TripID:      foundInvite.TripID,
		UserID:      record.UserID,
		Role:        tripdomain.RoleMember,
		DisplayName: displayName,
		JoinedAt:    record.Now,
	}
	b.participants[foundInvite.TripID] = append(b.participants[foundInvite.TripID], participant)
	if foundTrip.EventContext != nil {
		meetingID := foundTrip.EventContext.MeetingID
		var meetingMemberID string
		for _, member := range b.meetingMembers[meetingID] {
			if member.UserID == record.UserID {
				meetingMemberID = member.ID
				break
			}
		}
		if meetingMemberID == "" {
			b.nextMeetingMember++
			meetingMemberID = testUUID(16000 + b.nextMeetingMember)
			b.meetingMembers[meetingID] = append(b.meetingMembers[meetingID], meetingdomain.MeetingMember{ID: meetingMemberID, MeetingID: meetingID, UserID: record.UserID, Role: meetingdomain.RoleMember, DisplayName: displayName, JoinedAt: record.Now})
		}
		b.nextEventMember++
		memberID := meetingMemberID
		b.eventParticipants[foundTrip.EventContext.EventID] = append(b.eventParticipants[foundTrip.EventContext.EventID], meetingdomain.EventParticipant{ID: testUUID(18000 + b.nextEventMember), EventID: foundTrip.EventContext.EventID, MeetingMemberID: &memberID, UserID: record.UserID, Role: meetingdomain.RoleMember, DisplayName: displayName, JoinedAt: record.Now})
	}
	return tripdomain.AcceptTripInviteResult{TripID: foundInvite.TripID, TripName: foundTrip.Name, Role: tripdomain.RoleMember, AlreadyAccepted: false}, nil
}

func (b *fakeAuthBackend) CountTripParticipants(_ context.Context, tripID string) (int, error) {
	return len(b.participants[tripID]), nil
}

func (b *fakeAuthBackend) ListTripParticipantPreviewNames(_ context.Context, tripID string) ([]string, error) {
	participants := b.participants[tripID]
	limit := len(participants)
	if limit > 3 {
		limit = 3
	}
	previewNames := make([]string, 0, limit)
	for _, participant := range participants[:limit] {
		previewNames = append(previewNames, participant.DisplayName)
	}
	return previewNames, nil
}

func (b *fakeAuthBackend) ListDayLodgingPlacesByTrip(_ context.Context, tripID string) ([]tripdomain.DayLodgingPlace, error) {
	lodgingPlaces := []tripdomain.DayLodgingPlace{}
	for key, place := range b.dayLodgingPlaces {
		if !strings.HasPrefix(key, tripID+":") {
			continue
		}
		lodgingPlaces = append(lodgingPlaces, tripdomain.DayLodgingPlace{Date: strings.TrimPrefix(key, tripID+":"), Place: place})
	}
	sort.Slice(lodgingPlaces, func(i, j int) bool { return lodgingPlaces[i].Date < lodgingPlaces[j].Date })
	return lodgingPlaces, nil
}

func (b *fakeAuthBackend) GetDayLodgingPlaceByTripAndDate(_ context.Context, tripID string, date string) (tripdomain.TripPlaceSummary, bool, error) {
	place, ok := b.dayLodgingPlaces[tripID+":"+date]
	return place, ok, nil
}

func (b *fakeAuthBackend) GetTripPlaceSummaryByTripAndPlace(_ context.Context, tripID string, tripPlaceID string) (tripdomain.TripPlaceSummary, bool, error) {
	place, ok := b.tripPlaces[tripID+":"+tripPlaceID]
	return place, ok, nil
}

func (b *fakeAuthBackend) ListTripPlaces(_ context.Context, tripID string) ([]tripdomain.TripPlaceSummary, error) {
	places := make([]tripdomain.TripPlaceSummary, 0)
	prefix := tripID + ":"
	for key, place := range b.tripPlaces {
		if strings.HasPrefix(key, prefix) {
			places = append(places, place)
		}
	}
	sort.SliceStable(places, func(i, j int) bool { return places[i].ID < places[j].ID })
	return places, nil
}

func (b *fakeAuthBackend) GetGoogleTripPlaceByGooglePlaceID(_ context.Context, tripID string, googlePlaceID string) (tripdomain.TripPlaceSummary, bool, error) {
	placeID, ok := b.googleTripPlaces[tripID+":"+googlePlaceID]
	if !ok {
		return tripdomain.TripPlaceSummary{}, false, nil
	}
	place, ok := b.tripPlaces[tripID+":"+placeID]
	return place, ok, nil
}

func (b *fakeAuthBackend) ListTripPlaceBookmarks(_ context.Context, tripID string) ([]placedomain.TripPlaceBookmark, error) {
	bookmarks := make([]placedomain.TripPlaceBookmark, 0)
	prefix := tripID + ":"
	for key, bookmark := range b.placeBookmarks {
		if strings.HasPrefix(key, prefix) {
			bookmarks = append(bookmarks, bookmark)
		}
	}
	sort.SliceStable(bookmarks, func(i, j int) bool { return bookmarks[i].ID < bookmarks[j].ID })
	return bookmarks, nil
}

func (b *fakeAuthBackend) SaveTripPlaceBookmark(_ context.Context, record placedomain.SaveTripPlaceBookmarkRecord) (placedomain.TripPlaceBookmark, error) {
	placeID, ok := b.googleTripPlaces[record.TripID+":"+record.GooglePlaceID]
	var place tripdomain.TripPlaceSummary
	if ok {
		place = b.tripPlaces[record.TripID+":"+placeID]
	} else {
		b.nextPlace++
		place = tripdomain.TripPlaceSummary{
			ID:        testUUID(6000 + b.nextPlace),
			Name:      record.Name,
			Address:   record.Address,
			PlaceType: record.PlaceType,
			RoutablePlace: &tripdomain.RoutablePlace{
				Provider:      "google",
				GooglePlaceID: record.GooglePlaceID,
				Latitude:      record.Latitude,
				Longitude:     record.Longitude,
			},
		}
		b.tripPlaces[record.TripID+":"+place.ID] = place
		b.googleTripPlaces[record.TripID+":"+record.GooglePlaceID] = place.ID
	}

	key := record.TripID + ":" + place.ID
	bookmark, ok := b.placeBookmarks[key]
	if !ok {
		bookmark = placedomain.TripPlaceBookmark{
			ID:        testUUID(8000 + len(b.placeBookmarks) + 1),
			TripID:    record.TripID,
			Place:     place,
			CreatedAt: b.TripToday(),
		}
	}
	bookmark.Category = record.Category
	bookmark.Place = place
	bookmark.UpdatedAt = b.TripToday()
	b.placeBookmarks[key] = bookmark
	return bookmark, nil
}

func (b *fakeAuthBackend) DeleteTripPlaceBookmark(_ context.Context, tripID string, bookmarkID string) (bool, error) {
	prefix := tripID + ":"
	for key, bookmark := range b.placeBookmarks {
		if strings.HasPrefix(key, prefix) && bookmark.ID == bookmarkID {
			delete(b.placeBookmarks, key)
			return true, nil
		}
	}
	return false, nil
}

func (b *fakeAuthBackend) SetDayLodgingPlace(_ context.Context, record tripdomain.SetDayLodgingPlaceRecord) (tripdomain.TripPlaceSummary, error) {
	place, ok := b.tripPlaces[record.TripID+":"+record.TripPlaceID]
	if !ok {
		return tripdomain.TripPlaceSummary{}, tripdomain.ErrNotFound
	}
	b.dayLodgingPlaces[record.TripID+":"+record.TripDayID] = place
	b.markDayScheduleLodging(record.TripID, record.TripDayID)
	return place, nil
}

func (b *fakeAuthBackend) CreateManualDayLodgingPlace(_ context.Context, record tripdomain.CreateManualDayLodgingPlaceRecord) (tripdomain.TripPlaceSummary, error) {
	b.nextPlace++
	place := tripdomain.TripPlaceSummary{
		ID:        testUUID(6000 + b.nextPlace),
		Name:      record.Name,
		Address:   record.Address,
		PlaceType: "lodging",
	}
	b.tripPlaces[record.TripID+":"+place.ID] = place
	b.dayLodgingPlaces[record.TripID+":"+record.TripDayID] = place
	b.markDayScheduleLodging(record.TripID, record.TripDayID)
	return place, nil
}

func (b *fakeAuthBackend) CreateManualTripPlace(_ context.Context, record tripdomain.CreateManualTripPlaceRecord) (tripdomain.TripPlaceSummary, error) {
	b.nextPlace++
	place := tripdomain.TripPlaceSummary{
		ID:        testUUID(6000 + b.nextPlace),
		Name:      record.Name,
		Address:   record.Address,
		PlaceType: record.PlaceType,
	}
	b.tripPlaces[record.TripID+":"+place.ID] = place
	return place, nil
}

func (b *fakeAuthBackend) CreateGoogleDayLodgingPlace(_ context.Context, record placedomain.CreateGoogleDayLodgingPlaceRecord) (tripdomain.TripPlaceSummary, error) {
	if placeID, ok := b.googleTripPlaces[record.TripID+":"+record.GooglePlaceID]; ok {
		place, ok := b.tripPlaces[record.TripID+":"+placeID]
		if !ok {
			return tripdomain.TripPlaceSummary{}, tripdomain.ErrNotFound
		}
		b.dayLodgingPlaces[record.TripID+":"+record.TripDayID] = place
		b.markDayScheduleLodging(record.TripID, record.TripDayID)
		return place, nil
	}

	b.nextPlace++
	place := tripdomain.TripPlaceSummary{
		ID:        testUUID(6000 + b.nextPlace),
		Name:      record.Name,
		Address:   record.Address,
		PlaceType: record.PlaceType,
		RoutablePlace: &tripdomain.RoutablePlace{
			Provider:      "google",
			GooglePlaceID: record.GooglePlaceID,
			Latitude:      record.Latitude,
			Longitude:     record.Longitude,
		},
	}
	b.tripPlaces[record.TripID+":"+place.ID] = place
	b.googleTripPlaces[record.TripID+":"+record.GooglePlaceID] = place.ID
	b.dayLodgingPlaces[record.TripID+":"+record.TripDayID] = place
	b.markDayScheduleLodging(record.TripID, record.TripDayID)
	return place, nil
}

func (b *fakeAuthBackend) DeleteDayLodgingPlace(_ context.Context, tripID string, date string) error {
	delete(b.dayLodgingPlaces, tripID+":"+date)
	b.markDayScheduleLodging(tripID, date)
	return nil
}

func (b *fakeAuthBackend) ListScheduleItemsByTripDay(_ context.Context, tripID string, date string) ([]tripdomain.ScheduleItem, error) {
	b.markDayScheduleLodging(tripID, date)
	return b.dayScheduleItems[tripID+":"+date], nil
}

func (b *fakeAuthBackend) ListTripScheduleItems(_ context.Context, tripID string) ([]tripdomain.TripScheduleItemsDayListItem, error) {
	prefix := tripID + ":"
	days := make([]tripdomain.TripScheduleItemsDayListItem, 0)
	for key, items := range b.dayScheduleItems {
		if !strings.HasPrefix(key, prefix) {
			continue
		}
		tripDayID := strings.TrimPrefix(key, prefix)
		b.markDayScheduleLodging(tripID, tripDayID)
		days = append(days, tripdomain.TripScheduleItemsDayListItem{TripDayID: tripDayID, Items: append([]tripdomain.ScheduleItem(nil), items...)})
	}
	sort.SliceStable(days, func(left, right int) bool { return days[left].TripDayID < days[right].TripDayID })
	return days, nil
}

func (b *fakeAuthBackend) ListDayExpensesByTripDay(_ context.Context, tripID string, date string) ([]tripdomain.DayExpenseListItem, error) {
	expenses := append([]tripdomain.DayExpenseListItem(nil), b.dayExpenses[tripID+":"+date]...)
	sort.SliceStable(expenses, func(left, right int) bool {
		if expenses[left].CreatedAt.Equal(expenses[right].CreatedAt) {
			return expenses[left].ID > expenses[right].ID
		}
		return expenses[left].CreatedAt.After(expenses[right].CreatedAt)
	})
	return expenses, nil
}

func (b *fakeAuthBackend) ListTripExpenses(_ context.Context, tripID string, searchQuery string) (tripdomain.ListTripExpensesResult, error) {
	b.listTripExpensesQ = searchQuery
	tripExpenses := append([]tripdomain.DayExpenseListItem(nil), b.tripExpenses[tripID]...)
	sort.SliceStable(tripExpenses, func(left, right int) bool {
		if tripExpenses[left].CreatedAt.Equal(tripExpenses[right].CreatedAt) {
			return tripExpenses[left].ID > tripExpenses[right].ID
		}
		return tripExpenses[left].CreatedAt.After(tripExpenses[right].CreatedAt)
	})

	prefix := tripID + ":"
	days := make([]tripdomain.TripExpenseDayListItem, 0)
	for key, dayExpenses := range b.dayExpenses {
		if !strings.HasPrefix(key, prefix) {
			continue
		}
		tripDayID := strings.TrimPrefix(key, prefix)
		expenses := append([]tripdomain.DayExpenseListItem(nil), dayExpenses...)
		sort.SliceStable(expenses, func(left, right int) bool {
			if expenses[left].CreatedAt.Equal(expenses[right].CreatedAt) {
				return expenses[left].ID > expenses[right].ID
			}
			return expenses[left].CreatedAt.After(expenses[right].CreatedAt)
		})
		days = append(days, tripdomain.TripExpenseDayListItem{TripDayID: tripDayID, Expenses: expenses})
	}
	sort.SliceStable(days, func(left, right int) bool { return days[left].TripDayID < days[right].TripDayID })
	return tripdomain.ListTripExpensesResult{TripExpenses: tripExpenses, Days: days}, nil
}

func (b *fakeAuthBackend) GetTripSettlementInput(_ context.Context, tripID string) (tripdomain.SettlementInput, error) {
	participants := make([]tripdomain.SettlementParticipantInput, 0, len(b.participants[tripID]))
	for _, participant := range b.participants[tripID] {
		participants = append(participants, tripdomain.SettlementParticipantInput{
			ParticipantID: participant.ID,
			DisplayName:   participant.DisplayName,
			JoinedAt:      participant.JoinedAt,
		})
	}

	expenses := make([]tripdomain.SettlementExpenseInput, 0)
	for _, tripExpense := range b.tripExpenses[tripID] {
		if !tripExpense.IncludeInSettlement {
			continue
		}
		splits := make([]tripdomain.SettlementSplitInput, 0, len(tripExpense.Splits))
		for _, split := range tripExpense.Splits {
			splits = append(splits, tripdomain.SettlementSplitInput{
				ParticipantID:   copyStringPtr(split.Participant.ParticipantID),
				DisplayName:     split.Participant.DisplayName,
				ParticipantLive: split.Participant.ParticipantID != nil,
				AmountMinor:     split.AmountMinor,
				SplitOrder:      split.SplitOrder,
			})
		}
		expenses = append(expenses, tripdomain.SettlementExpenseInput{
			ExpenseID:            tripExpense.ID,
			Currency:             tripExpense.Currency,
			AmountMinor:          tripExpense.AmountMinor,
			PayerParticipantID:   copyStringPtr(tripExpense.Payer.ParticipantID),
			PayerDisplayName:     tripExpense.Payer.DisplayName,
			PayerParticipantLive: tripExpense.Payer.ParticipantID != nil,
			Splits:               splits,
		})
	}
	prefix := tripID + ":"
	for key, dayExpenses := range b.dayExpenses {
		if !strings.HasPrefix(key, prefix) {
			continue
		}
		for _, dayExpense := range dayExpenses {
			if !dayExpense.IncludeInSettlement {
				continue
			}
			splits := make([]tripdomain.SettlementSplitInput, 0, len(dayExpense.Splits))
			for _, split := range dayExpense.Splits {
				splits = append(splits, tripdomain.SettlementSplitInput{
					ParticipantID:   copyStringPtr(split.Participant.ParticipantID),
					DisplayName:     split.Participant.DisplayName,
					ParticipantLive: split.Participant.ParticipantID != nil,
					AmountMinor:     split.AmountMinor,
					SplitOrder:      split.SplitOrder,
				})
			}
			expenses = append(expenses, tripdomain.SettlementExpenseInput{
				ExpenseID:            dayExpense.ID,
				Currency:             dayExpense.Currency,
				AmountMinor:          dayExpense.AmountMinor,
				PayerParticipantID:   copyStringPtr(dayExpense.Payer.ParticipantID),
				PayerDisplayName:     dayExpense.Payer.DisplayName,
				PayerParticipantLive: dayExpense.Payer.ParticipantID != nil,
				Splits:               splits,
			})
		}
	}
	return tripdomain.SettlementInput{Participants: participants, Expenses: expenses}, nil
}

func testStringPtr(value string) *string {
	return &value
}

func copyStringPtr(value *string) *string {
	if value == nil || *value == "" {
		return nil
	}
	copyValue := *value
	return &copyValue
}

func fakeExpenseCurrency(value *string, fallback string) string {
	if value == nil || strings.TrimSpace(*value) == "" {
		return fallback
	}
	return strings.TrimSpace(*value)
}

func fakeExpenseCategory(value *string, fallback string) string {
	if value != nil && strings.TrimSpace(*value) != "" {
		return strings.TrimSpace(*value)
	}
	if strings.TrimSpace(fallback) != "" {
		return strings.TrimSpace(fallback)
	}
	return tripdomain.ExpenseCategoryEtc
}

func (b *fakeAuthBackend) GetExpenseEventForParticipant(_ context.Context, eventID string, userID string) (tripdomain.EventLedgerContext, bool, error) {
	event, ok := b.events[eventID]
	if !ok {
		return tripdomain.EventLedgerContext{}, false, nil
	}
	for _, participant := range b.eventParticipants[eventID] {
		if participant.UserID == userID {
			return tripdomain.EventLedgerContext{EventID: event.ID, DefaultCurrency: event.DefaultCurrency, EventType: event.EventType, Status: event.Status, CurrentParticipantID: participant.ID}, true, nil
		}
	}
	return tripdomain.EventLedgerContext{}, false, nil
}

func (b *fakeAuthBackend) ListEventExpenses(_ context.Context, eventID string) (tripdomain.ListEventExpensesResult, error) {
	expenses := append([]tripdomain.Expense(nil), b.eventExpenses[eventID]...)
	sort.SliceStable(expenses, func(left, right int) bool {
		if expenses[left].CreatedAt.Equal(expenses[right].CreatedAt) {
			return expenses[left].ID > expenses[right].ID
		}
		return expenses[left].CreatedAt.After(expenses[right].CreatedAt)
	})
	return tripdomain.ListEventExpensesResult{Expenses: expenses}, nil
}

func (b *fakeAuthBackend) GetEventSettlementInput(_ context.Context, eventID string) (tripdomain.SettlementInput, error) {
	participants := make([]tripdomain.SettlementParticipantInput, 0, len(b.eventParticipants[eventID]))
	for _, participant := range b.eventParticipants[eventID] {
		participants = append(participants, tripdomain.SettlementParticipantInput{ParticipantID: participant.ID, DisplayName: participant.DisplayName, JoinedAt: participant.JoinedAt})
	}
	expenses := make([]tripdomain.SettlementExpenseInput, 0, len(b.eventExpenses[eventID]))
	for _, expense := range b.eventExpenses[eventID] {
		if !expense.IncludeInSettlement {
			continue
		}
		splits := make([]tripdomain.SettlementSplitInput, 0, len(expense.Splits))
		for index, split := range expense.Splits {
			splits = append(splits, tripdomain.SettlementSplitInput{ParticipantID: copyStringPtr(split.Participant.ParticipantID), DisplayName: split.Participant.DisplayName, ParticipantLive: split.Participant.ParticipantID != nil, AmountMinor: split.AmountMinor, SplitOrder: index + 1})
		}
		expenses = append(expenses, tripdomain.SettlementExpenseInput{ExpenseID: expense.ID, Currency: expense.Currency, AmountMinor: expense.AmountMinor, PayerParticipantID: copyStringPtr(expense.Payer.ParticipantID), PayerDisplayName: expense.Payer.DisplayName, PayerParticipantLive: expense.Payer.ParticipantID != nil, Splits: splits})
	}
	return tripdomain.SettlementInput{Participants: participants, Expenses: expenses}, nil
}

func (b *fakeAuthBackend) GetEventExpenseByID(_ context.Context, eventID string, expenseID string) (tripdomain.Expense, bool, error) {
	for _, expense := range b.eventExpenses[eventID] {
		if expense.ID == expenseID {
			return expense, true, nil
		}
	}
	return tripdomain.Expense{}, false, nil
}

func (b *fakeAuthBackend) CreateEventExpense(_ context.Context, record tripdomain.EventExpenseRecord) (tripdomain.CreateEventExpenseResult, error) {
	event, ok := b.events[record.EventID]
	if !ok {
		return tripdomain.CreateEventExpenseResult{}, tripdomain.ErrNotFound
	}
	payer, participantInputs, ok := b.eventExpensePayerAndParticipants(record.EventID, record.PayerParticipantID)
	if !ok {
		return tripdomain.CreateEventExpenseResult{}, tripdomain.ErrNotFound
	}
	splitRecords, err := tripdomain.BuildExpenseSplitRecords(record.AmountMinor, record.SplitPolicy, participantInputs, record.ParticipantIDs, record.ManualSplits)
	if err != nil {
		return tripdomain.CreateEventExpenseResult{}, err
	}
	b.nextExpense++
	expenseID := testUUID(9000 + b.nextExpense)
	expense := b.eventExpenseFromRecord(event, expenseID, record, payer, splitRecords, time.Date(2026, 7, 10, 12, b.nextExpense, 0, 0, time.UTC))
	b.eventExpenses[record.EventID] = append(b.eventExpenses[record.EventID], expense)
	return tripdomain.CreateEventExpenseResult{Expense: expense}, nil
}

func (b *fakeAuthBackend) UpdateEventExpense(_ context.Context, record tripdomain.EventExpenseRecord) (tripdomain.Expense, error) {
	event, ok := b.events[record.EventID]
	if !ok {
		return tripdomain.Expense{}, tripdomain.ErrNotFound
	}
	expenseIndex := -1
	for index, expense := range b.eventExpenses[record.EventID] {
		if expense.ID == record.ExpenseID {
			expenseIndex = index
			break
		}
	}
	if expenseIndex < 0 {
		return tripdomain.Expense{}, tripdomain.ErrNotFound
	}
	payer, participantInputs, ok := b.eventExpensePayerAndParticipants(record.EventID, record.PayerParticipantID)
	if !ok {
		return tripdomain.Expense{}, tripdomain.ErrNotFound
	}
	splitRecords, err := tripdomain.BuildExpenseSplitRecords(record.AmountMinor, record.SplitPolicy, participantInputs, record.ParticipantIDs, record.ManualSplits)
	if err != nil {
		return tripdomain.Expense{}, err
	}
	existing := b.eventExpenses[record.EventID][expenseIndex]
	expense := b.eventExpenseFromRecord(event, record.ExpenseID, record, payer, splitRecords, existing.CreatedAt)
	b.eventExpenses[record.EventID][expenseIndex] = expense
	return expense, nil
}

func (b *fakeAuthBackend) DeleteEventExpenseByID(_ context.Context, eventID string, expenseID string) (bool, error) {
	expenseIndex := -1
	for index, expense := range b.eventExpenses[eventID] {
		if expense.ID == expenseID {
			expenseIndex = index
			break
		}
	}
	if expenseIndex < 0 {
		return false, nil
	}
	b.eventExpenses[eventID] = append(b.eventExpenses[eventID][:expenseIndex], b.eventExpenses[eventID][expenseIndex+1:]...)
	return true, nil
}

func (b *fakeAuthBackend) eventExpensePayerAndParticipants(eventID string, payerID string) (meetingdomain.EventParticipant, []tripdomain.ExpenseSplitParticipant, bool) {
	participants := b.eventParticipants[eventID]
	inputs := make([]tripdomain.ExpenseSplitParticipant, 0, len(participants))
	var payer meetingdomain.EventParticipant
	for _, participant := range participants {
		if participant.ID == payerID {
			payer = participant
		}
		inputs = append(inputs, tripdomain.ExpenseSplitParticipant{ParticipantID: participant.ID, UserID: participant.UserID, DisplayName: participant.DisplayName, JoinedAt: participant.JoinedAt})
	}
	return payer, inputs, payer.ID != ""
}

func (b *fakeAuthBackend) eventExpenseFromRecord(event meetingdomain.Event, expenseID string, record tripdomain.EventExpenseRecord, payer meetingdomain.EventParticipant, splitRecords []tripdomain.CreateExpenseSplitRecord, createdAt time.Time) tripdomain.Expense {
	payerID := payer.ID
	payerDisplay := tripdomain.ExpenseParticipantDisplay{ParticipantID: &payerID, DisplayName: tripdomain.NormalizeParticipantDisplayName(payer.DisplayName), Source: tripdomain.ExpenseDisplaySourceLive}
	splits := make([]tripdomain.ExpenseSplit, 0, len(splitRecords))
	for _, splitRecord := range splitRecords {
		participantID := splitRecord.ParticipantID
		splits = append(splits, tripdomain.ExpenseSplit{Participant: tripdomain.ExpenseParticipantDisplay{ParticipantID: &participantID, DisplayName: splitRecord.ParticipantDisplayName, Source: tripdomain.ExpenseDisplaySourceLive}, AmountMinor: splitRecord.AmountMinor})
	}
	return tripdomain.Expense{ID: expenseID, EventID: event.ID, AnchorType: "event", ExpenseDate: record.ExpenseDate.Format("2006-01-02"), Title: record.Title, DisplayTitle: firstNonEmptyStringPtr(record.Title, "지출"), AmountMinor: record.AmountMinor, Currency: fakeExpenseCurrency(record.Currency, event.DefaultCurrency), ExpenseCategory: fakeExpenseCategory(record.ExpenseCategory, tripdomain.ExpenseCategoryEtc), ExpenseKind: record.ExpenseKind, Payer: payerDisplay, Memo: record.Memo, SplitPolicy: record.SplitPolicy, Splits: splits, IncludeInSettlement: record.IncludeInSettlement, CreatedAt: createdAt}
}

func (b *fakeAuthBackend) GetExpenseByTripDayAndID(_ context.Context, tripID string, tripDayID string, expenseID string) (tripdomain.Expense, bool, error) {
	for _, dayExpense := range b.dayExpenses[tripID+":"+tripDayID] {
		if dayExpense.ID == expenseID {
			return expenseFromDayExpenseListItem(tripID, dayExpense), true, nil
		}
	}
	return tripdomain.Expense{}, false, nil
}

func (b *fakeAuthBackend) GetTripExpenseByID(_ context.Context, tripID string, expenseID string) (tripdomain.Expense, bool, error) {
	expense, ok := b.tripExpenseDetail[tripID+":"+expenseID]
	if !ok {
		return tripdomain.Expense{}, false, nil
	}
	return expense, true, nil
}

func (b *fakeAuthBackend) UpdateTripExpense(_ context.Context, record tripdomain.UpdateExpenseRecord) (tripdomain.Expense, error) {
	if _, ok := b.trips[record.TripID]; !ok {
		return tripdomain.Expense{}, tripdomain.ErrNotFound
	}

	expenseIndex := -1
	for index, expense := range b.tripExpenses[record.TripID] {
		if expense.ID == record.ExpenseID {
			expenseIndex = index
			break
		}
	}
	if expenseIndex < 0 {
		return tripdomain.Expense{}, tripdomain.ErrNotFound
	}
	existingDetail, ok := b.tripExpenseDetail[record.TripID+":"+record.ExpenseID]
	if !ok {
		return tripdomain.Expense{}, tripdomain.ErrNotFound
	}

	var payer tripdomain.Participant
	for _, participant := range b.participants[record.TripID] {
		if participant.ID == record.PayerParticipantID {
			payer = participant
			break
		}
	}
	if payer.ID == "" {
		return tripdomain.Expense{}, tripdomain.ErrNotFound
	}

	allParticipants := make([]tripdomain.ExpenseSplitParticipant, 0, len(b.participants[record.TripID]))
	for _, participant := range b.participants[record.TripID] {
		allParticipants = append(allParticipants, tripdomain.ExpenseSplitParticipant{
			ParticipantID: participant.ID,
			DisplayName:   participant.DisplayName,
			JoinedAt:      participant.JoinedAt,
		})
	}
	splitRecords, err := tripdomain.BuildExpenseSplitRecords(record.AmountMinor, record.SplitPolicy, allParticipants, record.ParticipantIDs, record.ManualSplits)
	if err != nil {
		return tripdomain.Expense{}, err
	}

	payerID := payer.ID
	payerDisplay := tripdomain.ExpenseParticipantDisplay{ParticipantID: &payerID, DisplayName: tripdomain.NormalizeParticipantDisplayName(payer.DisplayName), Source: tripdomain.ExpenseDisplaySourceLive}
	splits := make([]tripdomain.ExpenseSplit, 0, len(splitRecords))
	daySplits := make([]tripdomain.DayExpenseSplitListItem, 0, len(splitRecords))
	for _, splitRecord := range splitRecords {
		participantID := splitRecord.ParticipantID
		participantDisplay := tripdomain.ExpenseParticipantDisplay{ParticipantID: &participantID, DisplayName: splitRecord.ParticipantDisplayName, Source: tripdomain.ExpenseDisplaySourceLive}
		splits = append(splits, tripdomain.ExpenseSplit{Participant: participantDisplay, AmountMinor: splitRecord.AmountMinor})
		daySplits = append(daySplits, tripdomain.DayExpenseSplitListItem{SplitOrder: splitRecord.SplitOrder, Participant: participantDisplay, AmountMinor: splitRecord.AmountMinor})
	}

	displayTitle := firstNonEmptyStringPtr(record.Title, "지출")
	includeInSettlement := existingDetail.IncludeInSettlement
	if record.IncludeInSettlement != nil {
		includeInSettlement = *record.IncludeInSettlement
	}
	currency := fakeExpenseCurrency(record.Currency, existingDetail.Currency)
	expenseCategory := fakeExpenseCategory(record.ExpenseCategory, existingDetail.ExpenseCategory)
	updatedTripExpense := tripdomain.DayExpenseListItem{
		ID:                  record.ExpenseID,
		AnchorType:          "trip",
		TripDayID:           nil,
		ScheduleItemID:      nil,
		ExpenseDate:         existingDetail.ExpenseDate,
		DisplayTitle:        displayTitle,
		Place:               nil,
		AmountMinor:         record.AmountMinor,
		Currency:            currency,
		ExpenseCategory:     expenseCategory,
		Payer:               payerDisplay,
		SplitPolicy:         record.SplitPolicy,
		Splits:              daySplits,
		IncludeInSettlement: includeInSettlement,
		CreatedAt:           existingDetail.CreatedAt,
	}
	b.tripExpenses[record.TripID][expenseIndex] = updatedTripExpense

	updatedDetail := tripdomain.Expense{
		ID:                  record.ExpenseID,
		TripID:              record.TripID,
		AnchorType:          "trip",
		TripDayID:           nil,
		ScheduleItemID:      nil,
		ExpenseDate:         existingDetail.ExpenseDate,
		Title:               record.Title,
		DisplayTitle:        displayTitle,
		Place:               nil,
		AmountMinor:         record.AmountMinor,
		Currency:            currency,
		ExpenseCategory:     expenseCategory,
		Payer:               payerDisplay,
		Memo:                record.Memo,
		SplitPolicy:         record.SplitPolicy,
		Splits:              splits,
		IncludeInSettlement: includeInSettlement,
		CreatedAt:           existingDetail.CreatedAt,
	}
	b.tripExpenseDetail[record.TripID+":"+record.ExpenseID] = updatedDetail
	return updatedDetail, nil
}

func (b *fakeAuthBackend) DeleteTripExpenseByID(_ context.Context, tripID string, expenseID string) (bool, error) {
	expenseIndex := -1
	for index, expense := range b.tripExpenses[tripID] {
		if expense.ID == expenseID {
			expenseIndex = index
			break
		}
	}
	if expenseIndex < 0 {
		return false, nil
	}
	b.tripExpenses[tripID] = append(b.tripExpenses[tripID][:expenseIndex], b.tripExpenses[tripID][expenseIndex+1:]...)
	delete(b.tripExpenseDetail, tripID+":"+expenseID)
	return true, nil
}

func (b *fakeAuthBackend) UpdateExpense(_ context.Context, record tripdomain.UpdateExpenseRecord) (tripdomain.Expense, error) {
	if _, ok := b.trips[record.TripID]; !ok {
		return tripdomain.Expense{}, tripdomain.ErrNotFound
	}

	key := record.TripID + ":" + record.TripDayID
	expenseIndex := -1
	for index, expense := range b.dayExpenses[key] {
		if expense.ID == record.ExpenseID {
			expenseIndex = index
			break
		}
	}
	if expenseIndex < 0 {
		return tripdomain.Expense{}, tripdomain.ErrNotFound
	}

	var payer tripdomain.Participant
	for _, participant := range b.participants[record.TripID] {
		if participant.ID == record.PayerParticipantID {
			payer = participant
			break
		}
	}
	if payer.ID == "" {
		return tripdomain.Expense{}, tripdomain.ErrNotFound
	}

	allParticipants := make([]tripdomain.ExpenseSplitParticipant, 0, len(b.participants[record.TripID]))
	for _, participant := range b.participants[record.TripID] {
		allParticipants = append(allParticipants, tripdomain.ExpenseSplitParticipant{
			ParticipantID: participant.ID,
			DisplayName:   participant.DisplayName,
			JoinedAt:      participant.JoinedAt,
		})
	}
	splitRecords, err := tripdomain.BuildExpenseSplitRecords(record.AmountMinor, record.SplitPolicy, allParticipants, record.ParticipantIDs, record.ManualSplits)
	if err != nil {
		return tripdomain.Expense{}, err
	}

	anchorType := "trip_day"
	var scheduleItemID *string
	var placeDisplay *tripdomain.ExpensePlaceDisplay
	displayTitle := "장소 없음"
	if record.ScheduleItemID != nil {
		var foundItem tripdomain.ScheduleItem
		for _, item := range b.dayScheduleItems[key] {
			if item.ID == *record.ScheduleItemID {
				foundItem = item
				break
			}
		}
		if foundItem.ID == "" {
			return tripdomain.Expense{}, tripdomain.ErrNotFound
		}
		itemID := foundItem.ID
		scheduleItemID = &itemID
		anchorType = "schedule_item"
		tripPlaceID := foundItem.Place.ID
		placeAddress := foundItem.Place.Address
		placeType := foundItem.Place.PlaceType
		placeDisplay = &tripdomain.ExpensePlaceDisplay{TripPlaceID: &tripPlaceID, Name: foundItem.Place.Name, Address: &placeAddress, PlaceType: &placeType, Source: tripdomain.ExpenseDisplaySourceLive}
		displayTitle = foundItem.Place.Name
	} else {
		placeAddress := "연결된 장소 없음"
		placeType := "etc"
		placeDisplay = &tripdomain.ExpensePlaceDisplay{Name: displayTitle, Address: &placeAddress, PlaceType: &placeType, Source: tripdomain.ExpenseDisplaySourceFallback}
	}

	payerID := payer.ID
	payerDisplay := tripdomain.ExpenseParticipantDisplay{ParticipantID: &payerID, DisplayName: tripdomain.NormalizeParticipantDisplayName(payer.DisplayName), Source: tripdomain.ExpenseDisplaySourceLive}
	splits := make([]tripdomain.ExpenseSplit, 0, len(splitRecords))
	daySplits := make([]tripdomain.DayExpenseSplitListItem, 0, len(splitRecords))
	for _, splitRecord := range splitRecords {
		participantID := splitRecord.ParticipantID
		participantDisplay := tripdomain.ExpenseParticipantDisplay{ParticipantID: &participantID, DisplayName: splitRecord.ParticipantDisplayName, Source: tripdomain.ExpenseDisplaySourceLive}
		splits = append(splits, tripdomain.ExpenseSplit{Participant: participantDisplay, AmountMinor: splitRecord.AmountMinor})
		daySplits = append(daySplits, tripdomain.DayExpenseSplitListItem{SplitOrder: splitRecord.SplitOrder, Participant: participantDisplay, AmountMinor: splitRecord.AmountMinor})
	}

	tripDayID := record.TripDayID
	existing := b.dayExpenses[key][expenseIndex]
	includeInSettlement := existing.IncludeInSettlement
	if record.IncludeInSettlement != nil {
		includeInSettlement = *record.IncludeInSettlement
	}
	currency := fakeExpenseCurrency(record.Currency, existing.Currency)
	expenseCategory := fakeExpenseCategory(record.ExpenseCategory, existing.ExpenseCategory)
	updatedDayExpense := tripdomain.DayExpenseListItem{
		ID:                  existing.ID,
		AnchorType:          anchorType,
		TripDayID:           &tripDayID,
		ScheduleItemID:      scheduleItemID,
		ExpenseDate:         existing.ExpenseDate,
		DisplayTitle:        displayTitle,
		Place:               placeDisplay,
		AmountMinor:         record.AmountMinor,
		Currency:            currency,
		ExpenseCategory:     expenseCategory,
		Payer:               payerDisplay,
		SplitPolicy:         record.SplitPolicy,
		Splits:              daySplits,
		IncludeInSettlement: includeInSettlement,
		CreatedAt:           existing.CreatedAt,
	}
	b.dayExpenses[key][expenseIndex] = updatedDayExpense

	return tripdomain.Expense{
		ID:                  updatedDayExpense.ID,
		TripID:              record.TripID,
		AnchorType:          updatedDayExpense.AnchorType,
		TripDayID:           updatedDayExpense.TripDayID,
		ScheduleItemID:      updatedDayExpense.ScheduleItemID,
		ExpenseDate:         updatedDayExpense.ExpenseDate,
		DisplayTitle:        updatedDayExpense.DisplayTitle,
		Place:               updatedDayExpense.Place,
		AmountMinor:         updatedDayExpense.AmountMinor,
		Currency:            updatedDayExpense.Currency,
		ExpenseCategory:     updatedDayExpense.ExpenseCategory,
		Payer:               updatedDayExpense.Payer,
		Memo:                record.Memo,
		SplitPolicy:         updatedDayExpense.SplitPolicy,
		Splits:              splits,
		IncludeInSettlement: includeInSettlement,
		CreatedAt:           updatedDayExpense.CreatedAt,
	}, nil
}

func (b *fakeAuthBackend) DeleteExpenseByTripDayAndID(_ context.Context, tripID string, tripDayID string, expenseID string) (bool, error) {
	key := tripID + ":" + tripDayID
	for index, expense := range b.dayExpenses[key] {
		if expense.ID == expenseID {
			b.dayExpenses[key] = append(b.dayExpenses[key][:index], b.dayExpenses[key][index+1:]...)
			return true, nil
		}
	}
	return false, nil
}

func expenseFromDayExpenseListItem(tripID string, expense tripdomain.DayExpenseListItem) tripdomain.Expense {
	return tripdomain.Expense{
		ID:                  expense.ID,
		TripID:              tripID,
		AnchorType:          expense.AnchorType,
		TripDayID:           expense.TripDayID,
		ScheduleItemID:      expense.ScheduleItemID,
		ExpenseDate:         expense.ExpenseDate,
		DisplayTitle:        expense.DisplayTitle,
		Place:               expense.Place,
		AmountMinor:         expense.AmountMinor,
		Currency:            expense.Currency,
		ExpenseCategory:     expense.ExpenseCategory,
		Payer:               expense.Payer,
		SplitPolicy:         expense.SplitPolicy,
		Splits:              expenseSplitsFromDaySplits(expense.Splits),
		IncludeInSettlement: expense.IncludeInSettlement,
		CreatedAt:           expense.CreatedAt,
	}
}

func expenseSplitsFromDaySplits(daySplits []tripdomain.DayExpenseSplitListItem) []tripdomain.ExpenseSplit {
	splits := make([]tripdomain.ExpenseSplit, 0, len(daySplits))
	for _, split := range daySplits {
		splits = append(splits, tripdomain.ExpenseSplit{Participant: split.Participant, AmountMinor: split.AmountMinor})
	}
	return splits
}

func (b *fakeAuthBackend) CreateQuickExpense(_ context.Context, record tripdomain.CreateQuickExpenseRecord) (tripdomain.CreateQuickExpenseResult, error) {
	foundTrip, ok := b.trips[record.TripID]
	if !ok {
		return tripdomain.CreateQuickExpenseResult{}, tripdomain.ErrNotFound
	}

	var foundItem tripdomain.ScheduleItem
	if record.ScheduleItemID != nil {
		for _, item := range b.dayScheduleItems[record.TripID+":"+record.TripDayID] {
			if item.ID == *record.ScheduleItemID {
				foundItem = item
				break
			}
		}
	}
	if foundItem.ID == "" {
		return tripdomain.CreateQuickExpenseResult{}, tripdomain.ErrNotFound
	}

	var payer tripdomain.Participant
	for _, participant := range b.participants[record.TripID] {
		if participant.ID == record.PayerParticipantID {
			payer = participant
			break
		}
	}
	if payer.ID == "" {
		return tripdomain.CreateQuickExpenseResult{}, tripdomain.ErrNotFound
	}

	allParticipants := make([]tripdomain.ExpenseSplitParticipant, 0, len(b.participants[record.TripID]))
	for _, participant := range b.participants[record.TripID] {
		allParticipants = append(allParticipants, tripdomain.ExpenseSplitParticipant{
			ParticipantID: participant.ID,
			DisplayName:   participant.DisplayName,
			JoinedAt:      participant.JoinedAt,
		})
	}
	splitRecords, err := tripdomain.BuildExpenseSplitRecords(record.AmountMinor, record.SplitPolicy, allParticipants, record.ParticipantIDs, record.ManualSplits)
	if err != nil {
		return tripdomain.CreateQuickExpenseResult{}, err
	}

	splits := make([]tripdomain.ExpenseSplit, 0, len(splitRecords))
	for _, splitRecord := range splitRecords {
		participantID := splitRecord.ParticipantID
		splits = append(splits, tripdomain.ExpenseSplit{
			Participant: tripdomain.ExpenseParticipantDisplay{ParticipantID: &participantID, DisplayName: splitRecord.ParticipantDisplayName, Source: tripdomain.ExpenseDisplaySourceLive},
			AmountMinor: splitRecord.AmountMinor,
		})
	}

	b.nextExpense++
	scheduleItemID := foundItem.ID
	tripPlaceID := foundItem.Place.ID
	payerParticipantID := payer.ID
	expenseID := testUUID(9000 + b.nextExpense)
	createdAt := time.Date(2026, 7, 10, 12, 0, 0, 0, time.UTC).Add(time.Duration(b.nextExpense) * time.Minute)
	placeAddress := foundItem.Place.Address
	placeType := foundItem.Place.PlaceType
	placeDisplay := &tripdomain.ExpensePlaceDisplay{TripPlaceID: &tripPlaceID, Name: foundItem.Place.Name, Address: &placeAddress, PlaceType: &placeType, Source: tripdomain.ExpenseDisplaySourceLive}
	payerDisplay := tripdomain.ExpenseParticipantDisplay{ParticipantID: &payerParticipantID, DisplayName: tripdomain.NormalizeParticipantDisplayName(payer.DisplayName), Source: tripdomain.ExpenseDisplaySourceLive}
	currency := fakeExpenseCurrency(record.Currency, foundTrip.DefaultCurrency)
	expenseCategory := fakeExpenseCategory(record.ExpenseCategory, foundItem.Place.PlaceType)

	daySplits := make([]tripdomain.DayExpenseSplitListItem, 0, len(splitRecords))
	for _, splitRecord := range splitRecords {
		participantID := splitRecord.ParticipantID
		daySplits = append(daySplits, tripdomain.DayExpenseSplitListItem{
			SplitOrder:  splitRecord.SplitOrder,
			Participant: tripdomain.ExpenseParticipantDisplay{ParticipantID: &participantID, DisplayName: splitRecord.ParticipantDisplayName, Source: tripdomain.ExpenseDisplaySourceLive},
			AmountMinor: splitRecord.AmountMinor,
		})
	}
	tripDayID := record.TripDayID
	b.dayExpenses[record.TripID+":"+record.TripDayID] = append(b.dayExpenses[record.TripID+":"+record.TripDayID], tripdomain.DayExpenseListItem{
		ID:                  expenseID,
		AnchorType:          "schedule_item",
		TripDayID:           &tripDayID,
		ScheduleItemID:      &scheduleItemID,
		ExpenseDate:         "2026-07-10",
		DisplayTitle:        foundItem.Place.Name,
		Place:               placeDisplay,
		AmountMinor:         record.AmountMinor,
		Currency:            currency,
		ExpenseCategory:     expenseCategory,
		ExpenseKind:         record.ExpenseKind,
		Payer:               payerDisplay,
		ClientMutationID:    record.ClientMutationID,
		SplitPolicy:         record.SplitPolicy,
		Splits:              daySplits,
		IncludeInSettlement: record.IncludeInSettlement,
		CreatedAt:           createdAt,
	})

	return tripdomain.CreateQuickExpenseResult{Expense: tripdomain.Expense{
		ID:                  expenseID,
		TripID:              record.TripID,
		AnchorType:          "schedule_item",
		TripDayID:           &tripDayID,
		ScheduleItemID:      &scheduleItemID,
		ExpenseDate:         "2026-07-10",
		DisplayTitle:        foundItem.Place.Name,
		Place:               placeDisplay,
		AmountMinor:         record.AmountMinor,
		Currency:            currency,
		ExpenseCategory:     expenseCategory,
		ExpenseKind:         record.ExpenseKind,
		Payer:               payerDisplay,
		Memo:                record.Memo,
		ClientMutationID:    record.ClientMutationID,
		SplitPolicy:         record.SplitPolicy,
		Splits:              splits,
		IncludeInSettlement: record.IncludeInSettlement,
		CreatedAt:           createdAt,
	}}, nil
}

func (b *fakeAuthBackend) CreateTripExpense(_ context.Context, record tripdomain.CreateTripExpenseRecord) (tripdomain.CreateTripExpenseResult, error) {
	foundTrip, ok := b.trips[record.TripID]
	if !ok {
		return tripdomain.CreateTripExpenseResult{}, tripdomain.ErrNotFound
	}

	var payer tripdomain.Participant
	for _, participant := range b.participants[record.TripID] {
		if participant.ID == record.PayerParticipantID {
			payer = participant
			break
		}
	}
	if payer.ID == "" {
		return tripdomain.CreateTripExpenseResult{}, tripdomain.ErrNotFound
	}

	anchorType := "trip"
	tripDayID := record.TripDayID
	scheduleItemID := record.ScheduleItemID
	var placeDisplay *tripdomain.ExpensePlaceDisplay
	displayTitle := firstNonEmptyStringPtr(record.Title, "지출")
	if record.ScheduleItemID != nil {
		var foundItem tripdomain.ScheduleItem
		var foundTripDayID string
		prefix := record.TripID + ":"
		for key, items := range b.dayScheduleItems {
			if !strings.HasPrefix(key, prefix) {
				continue
			}
			for _, item := range items {
				if item.ID == *record.ScheduleItemID {
					foundItem = item
					foundTripDayID = strings.TrimPrefix(key, prefix)
					break
				}
			}
			if foundItem.ID != "" {
				break
			}
		}
		if foundItem.ID == "" {
			return tripdomain.CreateTripExpenseResult{}, tripdomain.ErrNotFound
		}
		if record.TripDayID != nil && *record.TripDayID != foundTripDayID {
			return tripdomain.CreateTripExpenseResult{}, tripdomain.ErrValidation
		}
		anchorType = "schedule_item"
		tripDayID = &foundTripDayID
		scheduleItemID = &foundItem.ID
		tripPlaceID := foundItem.Place.ID
		placeAddress := foundItem.Place.Address
		placeType := foundItem.Place.PlaceType
		placeDisplay = &tripdomain.ExpensePlaceDisplay{TripPlaceID: &tripPlaceID, Name: foundItem.Place.Name, Address: &placeAddress, PlaceType: &placeType, Source: tripdomain.ExpenseDisplaySourceLive}
		displayTitle = firstNonEmptyStringPtr(record.Title, foundItem.Place.Name)
	} else if record.TripDayID != nil {
		anchorType = "trip_day"
	}

	allParticipants := make([]tripdomain.ExpenseSplitParticipant, 0, len(b.participants[record.TripID]))
	for _, participant := range b.participants[record.TripID] {
		allParticipants = append(allParticipants, tripdomain.ExpenseSplitParticipant{
			ParticipantID: participant.ID,
			DisplayName:   participant.DisplayName,
			JoinedAt:      participant.JoinedAt,
		})
	}
	splitRecords, err := tripdomain.BuildExpenseSplitRecords(record.AmountMinor, record.SplitPolicy, allParticipants, record.ParticipantIDs, record.ManualSplits)
	if err != nil {
		return tripdomain.CreateTripExpenseResult{}, err
	}

	splits := make([]tripdomain.ExpenseSplit, 0, len(splitRecords))
	daySplits := make([]tripdomain.DayExpenseSplitListItem, 0, len(splitRecords))
	for _, splitRecord := range splitRecords {
		participantID := splitRecord.ParticipantID
		participantDisplay := tripdomain.ExpenseParticipantDisplay{ParticipantID: &participantID, DisplayName: splitRecord.ParticipantDisplayName, Source: tripdomain.ExpenseDisplaySourceLive}
		splits = append(splits, tripdomain.ExpenseSplit{Participant: participantDisplay, AmountMinor: splitRecord.AmountMinor})
		daySplits = append(daySplits, tripdomain.DayExpenseSplitListItem{SplitOrder: splitRecord.SplitOrder, Participant: participantDisplay, AmountMinor: splitRecord.AmountMinor})
	}

	b.nextExpense++
	expenseID := testUUID(9000 + b.nextExpense)
	createdAt := time.Date(2026, 7, 10, 12, 0, 0, 0, time.UTC).Add(time.Duration(b.nextExpense) * time.Minute)
	payerParticipantID := payer.ID
	payerDisplay := tripdomain.ExpenseParticipantDisplay{ParticipantID: &payerParticipantID, DisplayName: tripdomain.NormalizeParticipantDisplayName(payer.DisplayName), Source: tripdomain.ExpenseDisplaySourceLive}
	placeTypeFallback := ""
	if placeDisplay != nil && placeDisplay.PlaceType != nil {
		placeTypeFallback = *placeDisplay.PlaceType
	}
	currency := fakeExpenseCurrency(record.Currency, foundTrip.DefaultCurrency)
	expenseCategory := fakeExpenseCategory(record.ExpenseCategory, placeTypeFallback)
	dayExpense := tripdomain.DayExpenseListItem{
		ID:                  expenseID,
		AnchorType:          anchorType,
		TripDayID:           tripDayID,
		ScheduleItemID:      scheduleItemID,
		ExpenseDate:         record.ExpenseDate.Format("2006-01-02"),
		DisplayTitle:        displayTitle,
		Place:               placeDisplay,
		AmountMinor:         record.AmountMinor,
		Currency:            currency,
		ExpenseCategory:     expenseCategory,
		Payer:               payerDisplay,
		SplitPolicy:         record.SplitPolicy,
		Splits:              daySplits,
		IncludeInSettlement: record.IncludeInSettlement,
		CreatedAt:           createdAt,
	}
	createdDetail := tripdomain.Expense{
		ID:                  expenseID,
		TripID:              record.TripID,
		AnchorType:          anchorType,
		TripDayID:           tripDayID,
		ScheduleItemID:      scheduleItemID,
		ExpenseDate:         dayExpense.ExpenseDate,
		Title:               record.Title,
		DisplayTitle:        displayTitle,
		Place:               placeDisplay,
		AmountMinor:         record.AmountMinor,
		Currency:            currency,
		ExpenseCategory:     expenseCategory,
		Payer:               payerDisplay,
		Memo:                record.Memo,
		SplitPolicy:         record.SplitPolicy,
		Splits:              splits,
		IncludeInSettlement: record.IncludeInSettlement,
		CreatedAt:           createdAt,
	}
	if anchorType == "trip" {
		b.tripExpenses[record.TripID] = append(b.tripExpenses[record.TripID], dayExpense)
		b.tripExpenseDetail[record.TripID+":"+expenseID] = createdDetail
	} else if tripDayID != nil {
		b.dayExpenses[record.TripID+":"+*tripDayID] = append(b.dayExpenses[record.TripID+":"+*tripDayID], dayExpense)
	}

	return tripdomain.CreateTripExpenseResult{Expense: createdDetail}, nil
}

func firstNonEmptyStringPtr(value *string, fallback string) string {
	if value == nil || strings.TrimSpace(*value) == "" {
		return fallback
	}
	return *value
}

func (b *fakeAuthBackend) CreateManualScheduleItem(_ context.Context, record tripdomain.CreateManualScheduleItemRecord) (tripdomain.ScheduleItem, error) {
	b.nextPlace++
	b.nextScheduleItem++
	key := record.TripID + ":" + record.TripDayID
	place := tripdomain.TripPlaceSummary{
		ID:        testUUID(6000 + b.nextPlace),
		Name:      record.Name,
		PlaceType: record.PlaceType,
		Address:   record.Address,
	}
	item := tripdomain.ScheduleItem{
		ID:            testUUID(5000 + b.nextScheduleItem),
		ItemOrder:     len(b.dayScheduleItems[key]) + 1,
		Version:       1,
		ItemType:      tripdomain.ScheduleItemTypePlace,
		Place:         place,
		PlaceSchedule: &tripdomain.PlaceScheduleItemDetails{Title: record.Name},
	}
	b.tripPlaces[record.TripID+":"+place.ID] = place
	b.dayScheduleItems[key] = append(b.dayScheduleItems[key], item)
	b.markDayScheduleLodging(record.TripID, record.TripDayID)
	return item, nil
}

func (b *fakeAuthBackend) AppendGooglePlaceScheduleItem(_ context.Context, record placedomain.AppendGooglePlaceScheduleItemRecord) (tripdomain.ScheduleItem, error) {
	place, ok := b.tripPlaces[record.TripID+":"+record.TripPlaceID]
	if !ok {
		return tripdomain.ScheduleItem{}, placedomain.ErrNotFound
	}
	key := record.TripID + ":" + record.TripDayID
	if !record.DuplicateConfirmed {
		for _, item := range b.dayScheduleItems[key] {
			if item.Place.ID == record.TripPlaceID {
				return tripdomain.ScheduleItem{}, placedomain.DuplicateDayPlaceConfirmationError{TripPlaceID: record.TripPlaceID}
			}
		}
	}
	b.nextScheduleItem++
	item := tripdomain.ScheduleItem{
		ID:            testUUID(5000 + b.nextScheduleItem),
		ItemOrder:     len(b.dayScheduleItems[key]) + 1,
		Version:       1,
		ItemType:      tripdomain.ScheduleItemTypePlace,
		StartTime:     record.StartTime,
		EndTime:       record.EndTime,
		Place:         place,
		PlaceSchedule: &tripdomain.PlaceScheduleItemDetails{Title: record.Title, Memo: record.Memo},
	}
	b.dayScheduleItems[key] = append(b.dayScheduleItems[key], item)
	b.markDayScheduleLodging(record.TripID, record.TripDayID)
	return item, nil
}

func (b *fakeAuthBackend) CreateGooglePlaceScheduleItem(ctx context.Context, record placedomain.CreateGooglePlaceScheduleItemRecord) (tripdomain.ScheduleItem, error) {
	if placeID, ok := b.googleTripPlaces[record.TripID+":"+record.GooglePlaceID]; ok {
		return b.AppendGooglePlaceScheduleItem(ctx, placedomain.AppendGooglePlaceScheduleItemRecord{
			TripID:             record.TripID,
			TripDayID:          record.TripDayID,
			TripPlaceID:        placeID,
			DuplicateConfirmed: record.DuplicateConfirmed,
			Title:              record.Title,
			StartTime:          record.StartTime,
			EndTime:            record.EndTime,
			Memo:               record.Memo,
		})
	}

	b.nextPlace++
	place := tripdomain.TripPlaceSummary{
		ID:        testUUID(6000 + b.nextPlace),
		Name:      record.Name,
		PlaceType: record.PlaceType,
		Address:   record.Address,
		RoutablePlace: &tripdomain.RoutablePlace{
			Provider:      "google",
			GooglePlaceID: record.GooglePlaceID,
			Latitude:      record.Latitude,
			Longitude:     record.Longitude,
		},
	}
	b.tripPlaces[record.TripID+":"+place.ID] = place
	b.googleTripPlaces[record.TripID+":"+record.GooglePlaceID] = place.ID
	return b.AppendGooglePlaceScheduleItem(ctx, placedomain.AppendGooglePlaceScheduleItemRecord{
		TripID:             record.TripID,
		TripDayID:          record.TripDayID,
		TripPlaceID:        place.ID,
		DuplicateConfirmed: record.DuplicateConfirmed,
		Title:              record.Title,
		StartTime:          record.StartTime,
		EndTime:            record.EndTime,
		Memo:               record.Memo,
	})
}

func (b *fakeAuthBackend) CreateGooglePlaceScheduleItemsBatch(ctx context.Context, record placedomain.CreateGooglePlaceScheduleItemsBatchRecord) (placedomain.CreateGooglePlaceScheduleItemsBatchMutationResult, error) {
	key := record.TripID + ":" + record.TripDayID
	resolvedPlaceIDs := make([]string, 0, len(record.Items))
	for _, recordItem := range record.Items {
		placeID := recordItem.TripPlaceID
		if placeID == "" {
			placeID = b.googleTripPlaces[record.TripID+":"+recordItem.GooglePlaceID]
		}
		resolvedPlaceIDs = append(resolvedPlaceIDs, placeID)
	}

	created := make([]tripdomain.ScheduleItem, 0, len(record.Items))
	for index, recordItem := range record.Items {
		placeID := resolvedPlaceIDs[index]
		if placeID == "" {
			b.nextPlace++
			place := tripdomain.TripPlaceSummary{
				ID:        testUUID(6000 + b.nextPlace),
				Name:      recordItem.Name,
				PlaceType: recordItem.PlaceType,
				Address:   recordItem.Address,
				RoutablePlace: &tripdomain.RoutablePlace{
					Provider:      "google",
					GooglePlaceID: recordItem.GooglePlaceID,
					Latitude:      recordItem.Latitude,
					Longitude:     recordItem.Longitude,
				},
			}
			b.tripPlaces[record.TripID+":"+place.ID] = place
			b.googleTripPlaces[record.TripID+":"+recordItem.GooglePlaceID] = place.ID
			placeID = place.ID
		}
		item, err := b.AppendGooglePlaceScheduleItem(ctx, placedomain.AppendGooglePlaceScheduleItemRecord{
			TripID:             record.TripID,
			TripDayID:          record.TripDayID,
			TripPlaceID:        placeID,
			DuplicateConfirmed: true,
			Title:              recordItem.Title,
		})
		if err != nil {
			return placedomain.CreateGooglePlaceScheduleItemsBatchMutationResult{}, err
		}
		created = append(created, item)
	}
	return placedomain.CreateGooglePlaceScheduleItemsBatchMutationResult{CreatedItems: created, ScheduleItems: b.dayScheduleItems[key]}, nil
}

func (b *fakeAuthBackend) GetScheduleItemByTripDayAndID(_ context.Context, tripID string, date string, itemID string) (tripdomain.ScheduleItem, bool, error) {
	for _, item := range b.dayScheduleItems[tripID+":"+date] {
		if item.ID == itemID {
			return item, true, nil
		}
	}
	return tripdomain.ScheduleItem{}, false, nil
}

func (b *fakeAuthBackend) ReorderScheduleItems(_ context.Context, record tripdomain.ReorderScheduleItemsRecord) ([]tripdomain.ScheduleItem, error) {
	b.reorderRecord = record
	if b.reorderErr != nil {
		return nil, b.reorderErr
	}
	return b.dayScheduleItems[record.TripID+":"+record.TripDayID], nil
}

func (b *fakeAuthBackend) MoveScheduleItemToDay(_ context.Context, record tripdomain.MoveScheduleItemToDayRecord) (tripdomain.MoveScheduleItemToDayMutationResult, error) {
	if b.moveErr != nil {
		return tripdomain.MoveScheduleItemToDayMutationResult{}, b.moveErr
	}
	sourceKey := record.TripID + ":" + record.SourceTripDayID
	targetKey := record.TripID + ":" + record.TargetTripDayID
	sourceItems := b.dayScheduleItems[sourceKey]
	moveIndex := -1
	for index, item := range sourceItems {
		if item.ID == record.ScheduleItemID {
			moveIndex = index
			break
		}
	}
	if moveIndex < 0 || sourceItems[moveIndex].Version != record.ClientVersion {
		return tripdomain.MoveScheduleItemToDayMutationResult{}, tripdomain.ErrConflict
	}

	movedItem := sourceItems[moveIndex]
	sourceItems = append(sourceItems[:moveIndex], sourceItems[moveIndex+1:]...)
	for index := range sourceItems {
		sourceItems[index].ItemOrder = index + 1
	}
	movedItem.Version++
	movedItem.ArrivedAt = nil
	movedItem.SkippedAt = nil
	targetItems := append([]tripdomain.ScheduleItem{}, b.dayScheduleItems[targetKey]...)
	movedItem.ItemOrder = len(targetItems) + 1
	targetItems = append(targetItems, movedItem)

	b.dayScheduleItems[sourceKey] = sourceItems
	b.dayScheduleItems[targetKey] = targetItems
	return tripdomain.MoveScheduleItemToDayMutationResult{MovedItem: movedItem, SourceItems: sourceItems, TargetItems: targetItems}, nil
}

func (b *fakeAuthBackend) MarkScheduleItemArrived(_ context.Context, record tripdomain.MarkScheduleItemArrivedRecord) (tripdomain.MarkScheduleItemArrivedMutationResult, error) {
	if b.arrivalErr != nil {
		return tripdomain.MarkScheduleItemArrivedMutationResult{}, b.arrivalErr
	}

	key := record.TripID + ":" + record.TripDayID
	items := b.dayScheduleItems[key]
	targetIndex := -1
	firstPendingIndex := -1
	for index, item := range items {
		if targetIndex < 0 && item.ID == record.ItemID {
			targetIndex = index
		}
		if firstPendingIndex < 0 && item.ArrivedAt == nil && item.SkippedAt == nil {
			firstPendingIndex = index
		}
	}
	if targetIndex < 0 {
		return tripdomain.MarkScheduleItemArrivedMutationResult{}, tripdomain.ErrNotFound
	}

	if items[targetIndex].SkippedAt != nil {
		return tripdomain.MarkScheduleItemArrivedMutationResult{}, tripdomain.ErrConflict
	}

	if items[targetIndex].ArrivedAt == nil {
		if firstPendingIndex < 0 || firstPendingIndex != targetIndex {
			return tripdomain.MarkScheduleItemArrivedMutationResult{}, tripdomain.ErrConflict
		}
		arrivedAt := time.Date(2026, 7, 10, 9, 30, 0, 0, time.UTC)
		items[targetIndex].ArrivedAt = &arrivedAt
		b.dayScheduleItems[key] = items
	}

	b.markDayScheduleLodging(record.TripID, record.TripDayID)
	items = b.dayScheduleItems[key]
	return tripdomain.MarkScheduleItemArrivedMutationResult{Item: items[targetIndex], Items: items}, nil
}

func (b *fakeAuthBackend) MarkScheduleItemSkipped(_ context.Context, record tripdomain.MarkScheduleItemSkippedRecord) (tripdomain.MarkScheduleItemSkippedMutationResult, error) {
	if b.skipErr != nil {
		return tripdomain.MarkScheduleItemSkippedMutationResult{}, b.skipErr
	}

	key := record.TripID + ":" + record.TripDayID
	items := b.dayScheduleItems[key]
	targetIndex := -1
	firstPendingIndex := -1
	for index, item := range items {
		if targetIndex < 0 && item.ID == record.ItemID {
			targetIndex = index
		}
		if firstPendingIndex < 0 && item.ArrivedAt == nil && item.SkippedAt == nil {
			firstPendingIndex = index
		}
	}
	if targetIndex < 0 {
		return tripdomain.MarkScheduleItemSkippedMutationResult{}, tripdomain.ErrNotFound
	}
	if items[targetIndex].ArrivedAt != nil {
		return tripdomain.MarkScheduleItemSkippedMutationResult{}, tripdomain.ErrConflict
	}

	if items[targetIndex].SkippedAt == nil {
		if firstPendingIndex < 0 || firstPendingIndex != targetIndex {
			return tripdomain.MarkScheduleItemSkippedMutationResult{}, tripdomain.ErrConflict
		}
		skippedAt := time.Date(2026, 7, 10, 10, 30, 0, 0, time.UTC)
		items[targetIndex].SkippedAt = &skippedAt
		b.dayScheduleItems[key] = items
	}

	b.markDayScheduleLodging(record.TripID, record.TripDayID)
	items = b.dayScheduleItems[key]
	return tripdomain.MarkScheduleItemSkippedMutationResult{Item: items[targetIndex], Items: items}, nil
}

func (b *fakeAuthBackend) RestoreScheduleItem(_ context.Context, record tripdomain.RestoreScheduleItemRecord) (tripdomain.RestoreScheduleItemMutationResult, error) {
	if b.restoreErr != nil {
		return tripdomain.RestoreScheduleItemMutationResult{}, b.restoreErr
	}

	key := record.TripID + ":" + record.TripDayID
	items := b.dayScheduleItems[key]
	targetIndex := -1
	for index, item := range items {
		if item.ID == record.ItemID {
			targetIndex = index
			break
		}
	}
	if targetIndex < 0 {
		return tripdomain.RestoreScheduleItemMutationResult{}, tripdomain.ErrNotFound
	}
	if items[targetIndex].ArrivedAt != nil {
		return tripdomain.RestoreScheduleItemMutationResult{}, tripdomain.ErrConflict
	}

	items[targetIndex].SkippedAt = nil
	b.dayScheduleItems[key] = items
	b.markDayScheduleLodging(record.TripID, record.TripDayID)
	items = b.dayScheduleItems[key]
	return tripdomain.RestoreScheduleItemMutationResult{Item: items[targetIndex], Items: items}, nil
}

func (b *fakeAuthBackend) UpdateScheduleItemPlace(_ context.Context, record tripdomain.UpdateScheduleItemRecord) (tripdomain.ScheduleItem, error) {
	var updated tripdomain.ScheduleItem
	for key, items := range b.dayScheduleItems {
		if !strings.HasPrefix(key, record.TripID+":") {
			continue
		}
		for index, item := range items {
			if key == record.TripID+":"+record.TripDayID && item.ID == record.ItemID {
				item.Place.Name = record.Name
				item.Place.Address = record.Address
				item.Place.PlaceType = record.PlaceType
				item.StartTime = record.StartTime
				item.EndTime = record.EndTime
				updated = item
				items[index] = item
				b.dayScheduleItems[key] = items
				break
			}
		}
	}
	if updated.ID == "" {
		return tripdomain.ScheduleItem{}, tripdomain.ErrNotFound
	}
	b.tripPlaces[record.TripID+":"+updated.Place.ID] = updated.Place
	for lodgingKey, lodgingPlace := range b.dayLodgingPlaces {
		if strings.HasPrefix(lodgingKey, record.TripID+":") && lodgingPlace.ID == updated.Place.ID {
			b.dayLodgingPlaces[lodgingKey] = updated.Place
		}
	}
	for key, items := range b.dayScheduleItems {
		if !strings.HasPrefix(key, record.TripID+":") {
			continue
		}
		for index, item := range items {
			if item.Place.ID == updated.Place.ID {
				item.Place = updated.Place
				items[index] = item
			}
		}
		b.dayScheduleItems[key] = items
	}
	return updated, nil
}

func (b *fakeAuthBackend) DeleteScheduleItem(_ context.Context, tripID string, date string, itemID string) (bool, error) {
	key := tripID + ":" + date
	items := b.dayScheduleItems[key]
	for index, item := range items {
		if item.ID != itemID {
			continue
		}
		placeID := item.Place.ID
		b.dayScheduleItems[key] = append(items[:index], items[index+1:]...)
		if !b.hasSchedulePlace(tripID, placeID) && !b.hasDayLodgingPlace(tripID, placeID) {
			delete(b.tripPlaces, tripID+":"+placeID)
			for lodgingKey, lodgingPlace := range b.dayLodgingPlaces {
				if strings.HasPrefix(lodgingKey, tripID+":") && lodgingPlace.ID == placeID {
					delete(b.dayLodgingPlaces, lodgingKey)
				}
			}
		}
		b.markDayScheduleLodging(tripID, date)
		return true, nil
	}
	return false, nil
}

func (b *fakeAuthBackend) GetCurrentTripParticipantID(_ context.Context, tripID string, userID string) (string, bool, error) {
	for _, participant := range b.participants[tripID] {
		if participant.UserID == userID {
			return participant.ID, true, nil
		}
	}
	return "", false, nil
}

func (b *fakeAuthBackend) ListTripParticipants(_ context.Context, tripID string) ([]tripdomain.ParticipantListItem, error) {
	participants := append([]tripdomain.Participant(nil), b.participants[tripID]...)
	sort.Slice(participants, func(i, j int) bool {
		leftRoleRank := 1
		if participants[i].Role == tripdomain.RoleOwner {
			leftRoleRank = 0
		}
		rightRoleRank := 1
		if participants[j].Role == tripdomain.RoleOwner {
			rightRoleRank = 0
		}
		if leftRoleRank != rightRoleRank {
			return leftRoleRank < rightRoleRank
		}
		if !participants[i].JoinedAt.Equal(participants[j].JoinedAt) {
			return participants[i].JoinedAt.Before(participants[j].JoinedAt)
		}
		return participants[i].ID < participants[j].ID
	})

	items := make([]tripdomain.ParticipantListItem, 0, len(participants))
	for _, participant := range participants {
		items = append(items, tripdomain.ParticipantListItem{
			ParticipantID: participant.ID,
			UserID:        participant.UserID,
			DisplayName:   participant.DisplayName,
			Role:          participant.Role,
			JoinedAt:      participant.JoinedAt,
		})
	}
	return items, nil
}

func (b *fakeAuthBackend) markDayScheduleLodging(tripID string, date string) {
	key := tripID + ":" + date
	lodgingPlace, ok := b.dayLodgingPlaces[key]
	items := b.dayScheduleItems[key]
	for index, item := range items {
		item.IsLodging = ok && item.Place.ID == lodgingPlace.ID
		items[index] = item
	}
	b.dayScheduleItems[key] = items
}

func (b *fakeAuthBackend) hasSchedulePlace(tripID string, placeID string) bool {
	for key, items := range b.dayScheduleItems {
		if !strings.HasPrefix(key, tripID+":") {
			continue
		}
		for _, item := range items {
			if item.Place.ID == placeID {
				return true
			}
		}
	}
	return false
}

func (b *fakeAuthBackend) hasDayLodgingPlace(tripID string, placeID string) bool {
	for key, place := range b.dayLodgingPlaces {
		if strings.HasPrefix(key, tripID+":") && place.ID == placeID {
			return true
		}
	}
	return false
}

func (b *fakeAuthBackend) ListTripsByParticipantUser(_ context.Context, userID, meetingID string) ([]tripdomain.ListItem, error) {
	b.listTripsUserID = userID
	if b.listedTrips != nil {
		return b.listedTrips, nil
	}

	trips := []tripdomain.ListItem{}
	for tripID, participants := range b.participants {
		for _, participant := range participants {
			if participant.UserID != userID {
				continue
			}
			foundTrip := b.trips[tripID]
			trips = append(trips, tripdomain.ListItem{
				ID:                foundTrip.ID,
				ParticipantID:     participant.ID,
				Name:              foundTrip.Name,
				StartDate:         foundTrip.StartDate,
				EndDate:           foundTrip.EndDate,
				DefaultCurrency:   foundTrip.DefaultCurrency,
				DefaultTravelMode: foundTrip.DefaultTravelMode,
				JoinedAt:          participant.JoinedAt,
				CreatedAt:         foundTrip.CreatedAt,
				MyRole:            participant.Role,
				ParticipantCount:  len(participants),
				EventContext:      foundTrip.EventContext,
			})
		}
	}
	sort.Slice(trips, func(i, j int) bool {
		if !trips[i].JoinedAt.Equal(trips[j].JoinedAt) {
			return trips[i].JoinedAt.After(trips[j].JoinedAt)
		}
		if !trips[i].CreatedAt.Equal(trips[j].CreatedAt) {
			return trips[i].CreatedAt.After(trips[j].CreatedAt)
		}
		return trips[i].ID > trips[j].ID
	})
	return trips, nil
}

type fakePlaceProvider struct {
	called             bool
	input              placedomain.ProviderSearchInput
	results            []placedomain.SearchResult
	err                error
	destinationCalled  bool
	destinationInput   placedomain.ProviderDestinationSearchInput
	destinationResults []placedomain.DestinationSearchResult
	destinationErr     error
	detailsCalled      bool
	detailsInput       placedomain.ProviderDetailsInput
	detailsInputs      []placedomain.ProviderDetailsInput
	details            placedomain.GooglePlaceDetails
	detailsByID        map[string]placedomain.GooglePlaceDetails
	detailsErr         error
	descriptionCalled  bool
	descriptionInput   placedomain.ProviderDescriptionInput
	description        placedomain.GooglePlaceDescription
	descriptionErr     error
	photoCalled        bool
	photoInput         placedomain.ProviderPhotoInput
	photo              placedomain.GooglePlacePhoto
	photoErr           error
}

func (p *fakePlaceProvider) Search(_ context.Context, input placedomain.ProviderSearchInput) ([]placedomain.SearchResult, error) {
	p.called = true
	p.input = input
	return p.results, p.err
}

func (p *fakePlaceProvider) SearchDestinations(_ context.Context, input placedomain.ProviderDestinationSearchInput) ([]placedomain.DestinationSearchResult, error) {
	p.destinationCalled = true
	p.destinationInput = input
	return p.destinationResults, p.destinationErr
}

func (p *fakePlaceProvider) Details(_ context.Context, input placedomain.ProviderDetailsInput) (placedomain.GooglePlaceDetails, error) {
	p.detailsCalled = true
	p.detailsInput = input
	p.detailsInputs = append(p.detailsInputs, input)
	if p.detailsByID != nil {
		return p.detailsByID[input.GooglePlaceID], p.detailsErr
	}
	return p.details, p.detailsErr
}

func (p *fakePlaceProvider) Description(_ context.Context, input placedomain.ProviderDescriptionInput) (placedomain.GooglePlaceDescription, error) {
	p.descriptionCalled = true
	p.descriptionInput = input
	return p.description, p.descriptionErr
}

func (p *fakePlaceProvider) Photo(_ context.Context, input placedomain.ProviderPhotoInput) (placedomain.GooglePlacePhoto, error) {
	p.photoCalled = true
	p.photoInput = input
	return p.photo, p.photoErr
}

type fakeRouteProvider struct {
	called bool
	input  routedomain.ProviderPreviewInput
	result routedomain.ProviderPreviewResult
	err    error
}

func (p *fakeRouteProvider) Preview(_ context.Context, input routedomain.ProviderPreviewInput) (routedomain.ProviderPreviewResult, error) {
	p.called = true
	p.input = input
	return p.result, p.err
}

func (b *fakeAuthBackend) GetTripParticipantID(_ context.Context, tripID string, userID string) (string, error) {
	for _, participant := range b.participants[tripID] {
		if participant.UserID == userID {
			return participant.ID, nil
		}
	}
	return "", flightdomain.ErrNotFound
}

func (b *fakeAuthBackend) CreateFlightWithPassengers(_ context.Context, record flightdomain.CreateFlightRecord) (flightdomain.FlightDetail, error) {
	b.nextFlight++
	now := time.Date(2026, 6, 22, 12, 0, 0, 0, time.UTC)
	flightRecord := flightdomain.Flight{
		ID:              testUUID(10000 + b.nextFlight),
		TripID:          record.TripID,
		DisplayTitle:    record.DisplayTitle,
		FlightNumber:    record.FlightNumber,
		Departure:       record.Departure,
		Arrival:         record.Arrival,
		CreatedByUserID: record.CreatedByUserID,
		CreatedAt:       now,
		UpdatedAt:       now,
	}
	passengers := b.flightPassengers(record.TripID, record.PassengerIDs)
	detail := flightdomain.FlightDetail{Flight: flightRecord, Passengers: passengers}
	b.flights[flightRecord.ID] = detail
	return detail, nil
}

func (b *fakeAuthBackend) UpdateFlight(_ context.Context, record flightdomain.UpdateFlightRecord) (flightdomain.FlightDetail, error) {
	detail, ok := b.flights[record.FlightID]
	if !ok || detail.TripID != record.TripID {
		return flightdomain.FlightDetail{}, flightdomain.ErrNotFound
	}
	detail.DisplayTitle = record.DisplayTitle
	detail.FlightNumber = record.FlightNumber
	detail.Departure = record.Departure
	detail.Arrival = record.Arrival
	detail.UpdatedAt = time.Date(2026, 6, 22, 12, 30, 0, 0, time.UTC)
	b.flights[record.FlightID] = detail
	return b.GetFlight(context.Background(), record.TripID, record.FlightID, record.UpdatedByUserID)
}

func (b *fakeAuthBackend) AddFlightPassengers(_ context.Context, record flightdomain.AddPassengersRecord) (flightdomain.FlightDetail, error) {
	detail, ok := b.flights[record.FlightID]
	if !ok || detail.TripID != record.TripID {
		return flightdomain.FlightDetail{}, flightdomain.ErrNotFound
	}
	for _, passengerID := range record.PassengerIDs {
		if passengerListContainsFake(detail.Passengers, passengerID) || !b.tripParticipantExists(record.TripID, passengerID) {
			return flightdomain.FlightDetail{}, flightdomain.ErrConflict
		}
		detail.Passengers = append(detail.Passengers, b.flightPassengers(record.TripID, []string{passengerID})...)
	}
	b.flights[record.FlightID] = detail
	return b.GetFlight(context.Background(), record.TripID, record.FlightID, record.AddedByUserID)
}

func (b *fakeAuthBackend) ListFlights(_ context.Context, tripID string, userID string) ([]flightdomain.FlightDetail, error) {
	result := []flightdomain.FlightDetail{}
	participantID, _ := b.GetTripParticipantID(context.Background(), tripID, userID)
	for _, detail := range b.flights {
		if detail.TripID != tripID {
			continue
		}
		copyDetail := detail
		if personal, ok := b.personalDetails[detail.ID+":"+participantID]; ok {
			copyDetail.MyPersonalDetail = &personal
		} else if passengerListContainsFake(detail.Passengers, participantID) {
			personal := flightdomain.PersonalDetail{FlightID: detail.ID, TripID: tripID, PassengerParticipantID: participantID}
			copyDetail.MyPersonalDetail = &personal
		} else {
			copyDetail.MyPersonalDetail = nil
		}
		result = append(result, copyDetail)
	}
	sort.Slice(result, func(i, j int) bool {
		return result[i].Departure.At.Before(result[j].Departure.At)
	})
	return result, nil
}

func (b *fakeAuthBackend) GetFlight(_ context.Context, tripID string, flightID string, userID string) (flightdomain.FlightDetail, error) {
	detail, ok := b.flights[flightID]
	if !ok || detail.TripID != tripID {
		return flightdomain.FlightDetail{}, flightdomain.ErrNotFound
	}
	participantID, _ := b.GetTripParticipantID(context.Background(), tripID, userID)
	if personal, ok := b.personalDetails[flightID+":"+participantID]; ok {
		detail.MyPersonalDetail = &personal
	} else if passengerListContainsFake(detail.Passengers, participantID) {
		personal := flightdomain.PersonalDetail{FlightID: flightID, TripID: tripID, PassengerParticipantID: participantID}
		detail.MyPersonalDetail = &personal
	} else {
		detail.MyPersonalDetail = nil
	}
	return detail, nil
}

func (b *fakeAuthBackend) GetFlightPassengerParticipantID(_ context.Context, tripID string, flightID string, userID string) (string, error) {
	detail, ok := b.flights[flightID]
	if !ok || detail.TripID != tripID {
		return "", flightdomain.ErrNotFound
	}
	participantID, err := b.GetTripParticipantID(context.Background(), tripID, userID)
	if err != nil {
		return "", err
	}
	for _, passenger := range detail.Passengers {
		if passenger.ParticipantID == participantID {
			return participantID, nil
		}
	}
	return "", flightdomain.ErrNotFound
}

func (b *fakeAuthBackend) UpsertPersonalDetail(_ context.Context, record flightdomain.UpsertPersonalDetailRecord) (flightdomain.PersonalDetail, error) {
	b.nextPersonal++
	now := time.Date(2026, 6, 22, 12, 0, 0, 0, time.UTC)
	key := record.FlightID + ":" + record.PassengerParticipantID
	detail := b.personalDetails[key]
	if detail.ID == "" {
		detail.ID = testUUID(11000 + b.nextPersonal)
		detail.FlightID = record.FlightID
		detail.TripID = record.TripID
		detail.PassengerParticipantID = record.PassengerParticipantID
		detail.CreatedByUserID = record.CreatedByUserID
		detail.CreatedAt = now
	}
	detail.ReservationNumber = record.ReservationNumber
	detail.Seat = record.Seat
	detail.CheckInURL = record.CheckInURL
	detail.UpdatedAt = now
	b.personalDetails[key] = detail
	return detail, nil
}

func (b *fakeAuthBackend) UpsertBoardingPassMetadata(_ context.Context, record flightdomain.UpsertBoardingPassMetadataRecord) (flightdomain.PersonalDetail, *flightdomain.BoardingPassObject, error) {
	b.nextPersonal++
	now := time.Date(2026, 6, 22, 12, 0, 0, 0, time.UTC)
	key := record.FlightID + ":" + record.PassengerParticipantID
	detail := b.personalDetails[key]
	var oldObject *flightdomain.BoardingPassObject
	if detail.BoardingPass.Exists {
		oldObject = &flightdomain.BoardingPassObject{Bucket: "test-bucket", ObjectKey: "old-object", ContentType: *detail.BoardingPass.ContentType, ByteSize: *detail.BoardingPass.ByteSize, UploadedAt: *detail.BoardingPass.UploadedAt}
	}
	if detail.ID == "" {
		detail.ID = testUUID(11000 + b.nextPersonal)
		detail.FlightID = record.FlightID
		detail.TripID = record.TripID
		detail.PassengerParticipantID = record.PassengerParticipantID
		detail.CreatedByUserID = record.CreatedByUserID
		detail.CreatedAt = now
	}
	contentType := record.Object.ContentType
	byteSize := record.Object.ByteSize
	uploadedAt := record.Object.UploadedAt
	detail.BoardingPass = flightdomain.BoardingPassSummary{Exists: true, ContentType: &contentType, ByteSize: &byteSize, UploadedAt: &uploadedAt}
	detail.UpdatedAt = now
	b.personalDetails[key] = detail
	return detail, oldObject, nil
}

func (b *fakeAuthBackend) ClearBoardingPassMetadata(_ context.Context, tripID string, flightID string, passengerParticipantID string) (*flightdomain.BoardingPassObject, error) {
	key := flightID + ":" + passengerParticipantID
	detail := b.personalDetails[key]
	if !detail.BoardingPass.Exists {
		return nil, nil
	}
	oldObject := flightdomain.BoardingPassObject{Bucket: "test-bucket", ObjectKey: "old-object", ContentType: *detail.BoardingPass.ContentType, ByteSize: *detail.BoardingPass.ByteSize, UploadedAt: *detail.BoardingPass.UploadedAt}
	detail.BoardingPass = flightdomain.BoardingPassSummary{}
	b.personalDetails[key] = detail
	return &oldObject, nil
}

func (b *fakeAuthBackend) GetBoardingPassObject(_ context.Context, tripID string, flightID string, passengerParticipantID string) (flightdomain.BoardingPassObject, error) {
	detail := b.personalDetails[flightID+":"+passengerParticipantID]
	if !detail.BoardingPass.Exists {
		return flightdomain.BoardingPassObject{}, flightdomain.ErrNotFound
	}
	return flightdomain.BoardingPassObject{Bucket: "test-bucket", ObjectKey: "object", ContentType: *detail.BoardingPass.ContentType, ByteSize: *detail.BoardingPass.ByteSize, UploadedAt: *detail.BoardingPass.UploadedAt}, nil
}

type fakeBoardingPassObjectStore struct{}

func (s *fakeBoardingPassObjectStore) UploadBoardingPass(_ context.Context, objectKey string, contentType string, data []byte) (flightdomain.BoardingPassObject, error) {
	generation := "1"
	return flightdomain.BoardingPassObject{Bucket: "test-bucket", ObjectKey: objectKey, Generation: &generation, ContentType: contentType, ByteSize: len(data), UploadedAt: time.Date(2026, 6, 22, 12, 30, 0, 0, time.UTC)}, nil
}

func (s *fakeBoardingPassObjectStore) DeleteObject(_ context.Context, object flightdomain.BoardingPassObject) error {
	return nil
}

func (s *fakeBoardingPassObjectStore) SignedGetURL(_ context.Context, object flightdomain.BoardingPassObject, ttl time.Duration) (flightdomain.SignedBoardingPassURL, error) {
	return flightdomain.SignedBoardingPassURL{URL: "https://storage.example/signed", ExpiresAt: time.Date(2026, 6, 22, 12, 35, 0, 0, time.UTC), ContentType: object.ContentType, ByteSize: object.ByteSize}, nil
}

func (b *fakeAuthBackend) tripParticipantExists(tripID string, participantID string) bool {
	for _, participant := range b.participants[tripID] {
		if participant.ID == participantID {
			return true
		}
	}
	return false
}

func passengerListContainsFake(passengers []flightdomain.Passenger, participantID string) bool {
	for _, passenger := range passengers {
		if passenger.ParticipantID == participantID {
			return true
		}
	}
	return false
}

func (b *fakeAuthBackend) flightPassengers(tripID string, passengerIDs []string) []flightdomain.Passenger {
	participantsByID := map[string]tripdomain.Participant{}
	for _, participant := range b.participants[tripID] {
		participantsByID[participant.ID] = participant
	}
	passengers := make([]flightdomain.Passenger, 0, len(passengerIDs))
	for _, participantID := range passengerIDs {
		participant := participantsByID[participantID]
		passengers = append(passengers, flightdomain.Passenger{ParticipantID: participantID, DisplayName: participant.DisplayName})
	}
	return passengers
}

func testUUID(value int) string {
	return fmt.Sprintf("00000000-0000-0000-0000-%012d", value)
}
