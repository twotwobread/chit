/* generated using openapi-typescript-codegen -- do not edit */
/* istanbul ignore file */
/* tslint:disable */
/* eslint-disable */
import type { ExpenseAnchorType } from './ExpenseAnchorType';
import type { ExpenseCalculation } from './ExpenseCalculation';
import type { ExpenseCategory } from './ExpenseCategory';
import type { ExpenseKind } from './ExpenseKind';
import type { ExpenseParticipantDisplay } from './ExpenseParticipantDisplay';
import type { ExpensePaymentPart } from './ExpensePaymentPart';
import type { ExpensePlaceDisplay } from './ExpensePlaceDisplay';
import type { ExpenseReceiptSummary } from './ExpenseReceiptSummary';
import type { ExpenseSplit } from './ExpenseSplit';
import type { ExpenseSplitPolicy } from './ExpenseSplitPolicy';
import type { PaymentMethod } from './PaymentMethod';
import type { SupportedCurrency } from './SupportedCurrency';
import type { WalletSource } from './WalletSource';
export type Expense = {
    /**
     * Ordered personal contributions in the expense currency. The first participant matches the primary payer. A mixed creation requires requestId. The total must equal amountMinor.
     */
    payments?: Array<ExpensePaymentPart>;
    paymentMethod?: PaymentMethod;
    walletSource?: WalletSource;
    id: string;
    tripId: string;
    anchorType: ExpenseAnchorType;
    tripDayId: string | null;
    /**
     * Source schedule item. Present for schedule-item expenses; may become null if later detached to trip-level.
     */
    scheduleItemId: string | null;
    expenseDate: string;
    /**
     * Optional stored title supplied by the user for general expenses.
     */
    title: string | null;
    /**
     * User-facing title resolved by the server.
     */
    displayTitle: string;
    place: ExpensePlaceDisplay | null;
    amountMinor: number;
    currency: SupportedCurrency;
    expenseCategory: ExpenseCategory;
    expenseKind: ExpenseKind;
    payer: ExpenseParticipantDisplay;
    memo: string | null;
    /**
     * Client-generated idempotency key when this expense was created by an offline/retry-capable client.
     */
    clientMutationId: string | null;
    splitPolicy: ExpenseSplitPolicy;
    splits: Array<ExpenseSplit>;
    /**
     * Whether this expense is included in final settlement calculations. False means it was settled on-site and remains in history/total spend only.
     */
    includeInSettlement: boolean;
    receipt: ExpenseReceiptSummary;
    createdAt: string;
    /**
     * On detail reads, true only for the original expense author.
     */
    canEditCalculation?: boolean;
    calculation?: ExpenseCalculation;
};
