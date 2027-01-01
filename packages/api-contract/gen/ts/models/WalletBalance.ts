/* generated using openapi-typescript-codegen -- do not edit */
/* istanbul ignore file */
/* tslint:disable */
/* eslint-disable */
import type { FundEntry } from './FundEntry';
import type { SupportedCurrency } from './SupportedCurrency';
export type WalletBalance = {
    currency: SupportedCurrency;
    personalMinor: number;
    fundEntries?: Array<FundEntry>;
    fundDepositMinor?: number;
    fundTransferMinor?: number;
    fundAdjustmentMinor?: number;
    fundMinor: number;
};
