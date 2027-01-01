/* generated using openapi-typescript-codegen -- do not edit */
/* istanbul ignore file */
/* tslint:disable */
/* eslint-disable */
import type { SupportedCurrency } from './SupportedCurrency';
import type { TripDefaultTravelMode } from './TripDefaultTravelMode';
import type { TripDestinationInput } from './TripDestinationInput';
import type { TripMeetingContextInput } from './TripMeetingContextInput';
export type CreateTripRequest = {
    /**
     * Display names of settlement participants without accounts.
     */
    guestNames?: Array<string>;
    name: string;
    /**
     * Start date in YYYY-MM-DD format. Must be today or later.
     */
    startDate: string;
    /**
     * End date in YYYY-MM-DD format. Must be today or later and not before startDate.
     */
    endDate: string;
    defaultCurrency: SupportedCurrency;
    defaultTravelMode?: TripDefaultTravelMode;
    meetingContext?: TripMeetingContextInput;
    destinations: Array<TripDestinationInput>;
};
