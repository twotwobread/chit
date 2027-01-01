/* generated using openapi-typescript-codegen -- do not edit */
/* istanbul ignore file */
/* tslint:disable */
/* eslint-disable */
export type FundEntry = {
    kind: 'deposit' | 'transfer' | 'adjust';
    amountMinor: number;
    recordedAt: string | null;
};
