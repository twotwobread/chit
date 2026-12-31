/* generated using openapi-typescript-codegen -- do not edit */
/* istanbul ignore file */
/* tslint:disable */
/* eslint-disable */
export type PersonalSettlementRequest = {
    id: string;
    eventId: string;
    eventTitle: string;
    /**
     * Linked trip for opening its ledger; omitted for outings.
     */
    tripId?: string;
    status: 'pending' | 'sent' | 'confirmed';
    sending: boolean;
    counterpart: string;
    currency: string;
    amountMinor: number;
};
