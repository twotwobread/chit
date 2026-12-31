/* generated using openapi-typescript-codegen -- do not edit */
/* istanbul ignore file */
/* tslint:disable */
/* eslint-disable */
import type { CreateEventExpenseRequest } from '../models/CreateEventExpenseRequest';
import type { CreateEventExpenseResponse } from '../models/CreateEventExpenseResponse';
import type { CreateEventRequest } from '../models/CreateEventRequest';
import type { CreateEventResponse } from '../models/CreateEventResponse';
import type { GetEventExpenseResponse } from '../models/GetEventExpenseResponse';
import type { GetEventResponse } from '../models/GetEventResponse';
import type { GetEventSettlementResponse } from '../models/GetEventSettlementResponse';
import type { HomeOuting } from '../models/HomeOuting';
import type { LedgerClosePreview } from '../models/LedgerClosePreview';
import type { ListEventExpensesResponse } from '../models/ListEventExpensesResponse';
import type { PersonalSettlementRequest } from '../models/PersonalSettlementRequest';
import type { UpdateEventExpenseRequest } from '../models/UpdateEventExpenseRequest';
import type { UpdateEventExpenseResponse } from '../models/UpdateEventExpenseResponse';
import type { CancelablePromise } from '../core/CancelablePromise';
import { OpenAPI } from '../core/OpenAPI';
import { request as __request } from '../core/request';
export class EventsService {
    /**
     * Create an event
     * Creates an event under an existing saved meeting, a new saved meeting, or a hidden one-off meeting container.
     * @param requestBody
     * @returns CreateEventResponse Event created.
     * @throws ApiError
     */
    public static createEvent(
        requestBody: CreateEventRequest,
    ): CancelablePromise<CreateEventResponse> {
        return __request(OpenAPI, {
            method: 'POST',
            url: '/events',
            body: requestBody,
            mediaType: 'application/json',
            errors: {
                400: `Validation error.`,
                401: `Unauthorized.`,
                403: `Existing meeting is not accessible to the current user.`,
                500: `Unexpected server error.`,
            },
        });
    }
    /**
     * List expenses for an event
     * Returns event-scoped expense rows for a lightweight outing ledger.
     * @param eventId
     * @returns ListEventExpensesResponse Event expenses.
     * @throws ApiError
     */
    public static listEventExpenses(
        eventId: string,
    ): CancelablePromise<ListEventExpensesResponse> {
        return __request(OpenAPI, {
            method: 'GET',
            url: '/events/{eventId}/expenses',
            path: {
                'eventId': eventId,
            },
            errors: {
                400: `Validation error.`,
                401: `Unauthorized.`,
                404: `Event not found or not visible to the current user.`,
                500: `Unexpected server error.`,
            },
        });
    }
    /**
     * Create an event expense
     * Creates an outing event expense using event participants for payer and splits.
     * @param eventId
     * @param requestBody
     * @returns CreateEventExpenseResponse Event expense created.
     * @throws ApiError
     */
    public static createEventExpense(
        eventId: string,
        requestBody: CreateEventExpenseRequest,
    ): CancelablePromise<CreateEventExpenseResponse> {
        return __request(OpenAPI, {
            method: 'POST',
            url: '/events/{eventId}/expenses',
            path: {
                'eventId': eventId,
            },
            body: requestBody,
            mediaType: 'application/json',
            errors: {
                400: `Validation error.`,
                401: `Unauthorized.`,
                403: `Forbidden.`,
                404: `Event, payer, or split participant not found.`,
                500: `Unexpected server error.`,
            },
        });
    }
    /**
     * Get an event expense
     * @param eventId
     * @param expenseId
     * @returns GetEventExpenseResponse Event expense detail.
     * @throws ApiError
     */
    public static getEventExpense(
        eventId: string,
        expenseId: string,
    ): CancelablePromise<GetEventExpenseResponse> {
        return __request(OpenAPI, {
            method: 'GET',
            url: '/events/{eventId}/expenses/{expenseId}',
            path: {
                'eventId': eventId,
                'expenseId': expenseId,
            },
            errors: {
                400: `Validation error.`,
                401: `Unauthorized.`,
                404: `Event expense not found.`,
                500: `Unexpected server error.`,
            },
        });
    }
    /**
     * Update an event expense
     * @param eventId
     * @param expenseId
     * @param requestBody
     * @returns UpdateEventExpenseResponse Event expense updated.
     * @throws ApiError
     */
    public static updateEventExpense(
        eventId: string,
        expenseId: string,
        requestBody: UpdateEventExpenseRequest,
    ): CancelablePromise<UpdateEventExpenseResponse> {
        return __request(OpenAPI, {
            method: 'PUT',
            url: '/events/{eventId}/expenses/{expenseId}',
            path: {
                'eventId': eventId,
                'expenseId': expenseId,
            },
            body: requestBody,
            mediaType: 'application/json',
            errors: {
                400: `Validation error.`,
                401: `Unauthorized.`,
                403: `Forbidden.`,
                404: `Event expense not found.`,
                500: `Unexpected server error.`,
            },
        });
    }
    /**
     * Delete an event expense
     * @param eventId
     * @param expenseId
     * @returns void
     * @throws ApiError
     */
    public static deleteEventExpense(
        eventId: string,
        expenseId: string,
    ): CancelablePromise<void> {
        return __request(OpenAPI, {
            method: 'DELETE',
            url: '/events/{eventId}/expenses/{expenseId}',
            path: {
                'eventId': eventId,
                'expenseId': expenseId,
            },
            errors: {
                400: `Validation error.`,
                401: `Unauthorized.`,
                404: `Event expense not found.`,
                500: `Unexpected server error.`,
            },
        });
    }
    /**
     * @param eventId
     * @returns LedgerClosePreview Creator permission, closed state and confirmation preview.
     * @throws ApiError
     */
    public static previewLedgerClose(
        eventId: string,
    ): CancelablePromise<LedgerClosePreview> {
        return __request(OpenAPI, {
            method: 'GET',
            url: '/events/{eventId}/ledger-close',
            path: {
                'eventId': eventId,
            },
            errors: {
                401: `Unauthorized.`,
                404: `Event unavailable to this user.`,
                409: `Settlement cannot be calculated.`,
            },
        });
    }
    /**
     * @param eventId
     * @param requestBody
     * @returns any Authentication or validation error.
     * @throws ApiError
     */
    public static closeLedger(
        eventId: string,
        requestBody: {
            revision: string;
        },
    ): CancelablePromise<any> {
        return __request(OpenAPI, {
            method: 'POST',
            url: '/events/{eventId}/ledger-close',
            path: {
                'eventId': eventId,
            },
            body: requestBody,
            mediaType: 'application/json',
            errors: {
                403: `Only the creator can close the ledger.`,
                409: `Preview changed or cannot be finalized.`,
            },
        });
    }
    /**
     * @param today Local calendar date in YYYY-MM-DD format.
     * @returns HomeOuting Upcoming outings where the caller is an event participant, including one-off events.
     * @throws ApiError
     */
    public static listMyUpcomingOutings(
        today: string,
    ): CancelablePromise<Array<HomeOuting>> {
        return __request(OpenAPI, {
            method: 'GET',
            url: '/me/upcoming-outings',
            query: {
                'today': today,
            },
            errors: {
                400: `Invalid date.`,
                401: `Unauthorized.`,
            },
        });
    }
    /**
     * @returns PersonalSettlementRequest Immutable requests involving the authenticated user, newest closures first.
     * @throws ApiError
     */
    public static listMySettlementRequests(): CancelablePromise<Array<PersonalSettlementRequest>> {
        return __request(OpenAPI, {
            method: 'GET',
            url: '/me/settlement-requests',
            errors: {
                401: `Unauthorized.`,
            },
        });
    }
    /**
     * Sender records an external transfer. Repeated calls are idempotent.
     * @param requestId
     * @returns void
     * @throws ApiError
     */
    public static markSettlementSent(
        requestId: string,
    ): CancelablePromise<void> {
        return __request(OpenAPI, {
            method: 'PUT',
            url: '/me/settlement-requests/{requestId}/sent',
            path: {
                'requestId': requestId,
            },
            errors: {
                400: `Invalid request identifier.`,
                401: `Unauthorized.`,
                403: `Wrong participant role.`,
                404: `No visible request.`,
            },
        });
    }
    /**
     * Receiver acknowledges a previously sent transfer. Repeated calls are idempotent.
     * @param requestId
     * @returns void
     * @throws ApiError
     */
    public static confirmSettlementReceipt(
        requestId: string,
    ): CancelablePromise<void> {
        return __request(OpenAPI, {
            method: 'PUT',
            url: '/me/settlement-requests/{requestId}/confirmed',
            path: {
                'requestId': requestId,
            },
            errors: {
                400: `Invalid request identifier.`,
                401: `Unauthorized.`,
                403: `Wrong participant role.`,
                404: `No visible request.`,
                409: `Sender has not recorded the transfer yet.`,
            },
        });
    }
    /**
     * Get event settlement
     * Calculates settlement for one event using event participants and event-scoped expenses.
     * @param eventId
     * @returns GetEventSettlementResponse Event settlement.
     * @throws ApiError
     */
    public static getEventSettlement(
        eventId: string,
    ): CancelablePromise<GetEventSettlementResponse> {
        return __request(OpenAPI, {
            method: 'GET',
            url: '/events/{eventId}/settlement',
            path: {
                'eventId': eventId,
            },
            errors: {
                400: `Validation error.`,
                401: `Unauthorized.`,
                404: `Event not found or not visible to the current user.`,
                500: `Unexpected server error.`,
            },
        });
    }
    /**
     * Get event detail
     * Returns event detail for an authenticated current event participant.
     * @param eventId
     * @returns GetEventResponse Event detail.
     * @throws ApiError
     */
    public static getEvent(
        eventId: string,
    ): CancelablePromise<GetEventResponse> {
        return __request(OpenAPI, {
            method: 'GET',
            url: '/events/{eventId}',
            path: {
                'eventId': eventId,
            },
            errors: {
                400: `Validation error.`,
                401: `Unauthorized.`,
                404: `Event not found or not visible to the current user.`,
                500: `Unexpected server error.`,
            },
        });
    }
}
