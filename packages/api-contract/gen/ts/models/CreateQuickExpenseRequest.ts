/* generated using openapi-typescript-codegen -- do not edit */
/* istanbul ignore file */
/* tslint:disable */
/* eslint-disable */
import type { ExpenseCalculationInput } from './ExpenseCalculationInput';
import type { ExpenseCategory } from './ExpenseCategory';
import type { ExpenseKind } from './ExpenseKind';
import type { ExpensePaymentPart } from './ExpensePaymentPart';
import type { ExpenseSplitPolicy } from './ExpenseSplitPolicy';
import type { ManualExpenseSplitInput } from './ManualExpenseSplitInput';
import type { PaymentMethod } from './PaymentMethod';
import type { SupportedCurrency } from './SupportedCurrency';
import type { WalletSource } from './WalletSource';
export type CreateQuickExpenseRequest = {
    /**
     * Ordered personal contributions in the expense currency. The first participant matches the primary payer. A mixed creation requires requestId. The total must equal amountMinor.
     */
    payments?: Array<ExpensePaymentPart>;
    paymentMethod?: PaymentMethod;
    walletSource?: WalletSource;
    /**
     * Reuse the same ID and payload to replay the original creation result. Applies to all expenses and is required when walletSource is provided. A wallet source implies cash.
     */
    requestId?: string;
    /**
     * Optional schedule item for the selected Day. Must belong to tripId/tripDayId. When present, its place is authoritative.
     */
    scheduleItemId: string | null;
    /**
     * Optional trip-level place to link for a Day expense when no schedule item is selected. Does not create a schedule item.
     */
    tripPlaceId: string | null;
    /**
     * Positive amount in currency minor units.
     */
    amountMinor: number;
    /**
     * Expense currency. Defaults to the trip default currency when omitted.
     */
    currency?: SupportedCurrency;
    /**
     * Expense category used for settlement analytics. Defaults to linked place type when available, otherwise etc.
     */
    expenseCategory?: ExpenseCategory;
    /**
     * Expense kind. Defaults to regular when omitted. Public-fund expenses default to settlement-excluded unless includeInSettlement is explicitly provided.
     */
    expenseKind?: ExpenseKind;
    /**
     * Active trip participant who paid the expense.
     */
    payerParticipantId: string;
    splitPolicy: ExpenseSplitPolicy;
    /**
     * Required only when splitPolicy is equal. Must be omitted for manual.
     */
    participantIds?: Array<string>;
    /**
     * Required only when splitPolicy is manual. Must be omitted for equal.
     */
    splits?: Array<ManualExpenseSplitInput>;
    /**
     * Whether to include the expense in final settlement calculations. Defaults to true when omitted.
     */
    includeInSettlement?: boolean;
    /**
     * Optional client-generated idempotency key for offline/retry creates. Scoped by trip and creator.
     */
    clientMutationId?: string;
    /**
     * Optional memo stored with the quick expense create so offline retries do not need a follow-up update.
     */
    memo?: string | null;
    /**
     * Optional reviewed receipt draft to promote as the saved expense receipt. Must belong to the same trip and authenticated user.
     */
    receiptDraftId?: string | null;
    calculation?: ExpenseCalculationInput;
};
