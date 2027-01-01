/* generated using openapi-typescript-codegen -- do not edit */
/* istanbul ignore file */
/* tslint:disable */
/* eslint-disable */
import type { PaymentMethod } from './PaymentMethod';
import type { WalletSource } from './WalletSource';
export type ExpensePaymentPart = {
    participantId: string;
    /**
     * Payer name for saved contributions.
     */
    readonly displayName?: string;
    paymentMethod: PaymentMethod;
    amountMinor: number;
    /**
     * Only the authenticated payer's personal cash wallet can be linked in a mixed payment.
     */
    walletSource?: WalletSource;
};
