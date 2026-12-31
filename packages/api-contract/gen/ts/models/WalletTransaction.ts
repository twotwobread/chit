/* generated using openapi-typescript-codegen -- do not edit */
/* istanbul ignore file */
/* tslint:disable */
/* eslint-disable */
import type { SupportedCurrency } from './SupportedCurrency';
import type { WalletSource } from './WalletSource';
export type WalletTransaction = {
    requestId: string;
    kind: 'deposit' | 'transfer' | 'adjust';
    walletSource: WalletSource;
    currency: SupportedCurrency;
    amountMinor: number;
};
