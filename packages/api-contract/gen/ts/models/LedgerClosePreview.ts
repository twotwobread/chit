/* generated using openapi-typescript-codegen -- do not edit */
/* istanbul ignore file */
/* tslint:disable */
/* eslint-disable */
export type LedgerClosePreview = {
    canClose: boolean;
    closed: boolean;
    revision: string;
    transfers: Array<{
        sender: string;
        receiver: string;
        currency: string;
        amountMinor: number;
    }>;
};
