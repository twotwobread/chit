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
export type CreateTripExpenseRequest = {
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
     * Optional display title. Required when no schedule item is selected.
     */
    title: string | null;
    /**
     * Actual payment/business date. It may be outside the trip range.
     */
    expenseDate: string;
    /**
     * Optional related Day. If scheduleItemId is present, the server derives and validates the Day from the schedule item.
     */
    tripDayId: string | null;
    /**
     * Optional related schedule item. When present, the schedule item place is authoritative and takes precedence over tripPlaceId.
     */
    scheduleItemId: string | null;
    /**
     * Optional trip-level place to link when no schedule item is selected. Does not create or require a schedule item.
     */
    tripPlaceId: string | null;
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
    memo: string | null;
    /**
     * Whether to include the expense in final settlement calculations. Defaults to true when omitted.
     */
    includeInSettlement?: boolean;
    /**
     * Optional reviewed receipt draft to promote as the saved expense receipt. Must belong to the same trip and authenticated user.
     */
    receiptDraftId?: string | null;
    calculation?: ExpenseCalculationInput;
};
