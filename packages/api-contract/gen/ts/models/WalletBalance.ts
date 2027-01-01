/* generated using openapi-typescript-codegen -- do not edit */
/* istanbul ignore file */
/* tslint:disable */
/* eslint-disable */
import type { SupportedCurrency } from './SupportedCurrency';
export type WalletBalance = {
    currency: SupportedCurrency;
    personalMinor: number;
    fundDepositMinor?: number;
    fundTransferMinor?: number;
    fundAdjustmentMinor?: number;
    fundMinor: number;
};
