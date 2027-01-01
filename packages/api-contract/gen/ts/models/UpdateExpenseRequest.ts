/* generated using openapi-typescript-codegen -- do not edit */
/* istanbul ignore file */
/* tslint:disable */
/* eslint-disable */
import type { ExpenseCategory } from './ExpenseCategory';
import type { ExpenseKind } from './ExpenseKind';
import type { ExpensePaymentPart } from './ExpensePaymentPart';
import type { ExpenseSplitPolicy } from './ExpenseSplitPolicy';
import type { ManualExpenseSplitInput } from './ManualExpenseSplitInput';
import type { PaymentMethod } from './PaymentMethod';
import type { SupportedCurrency } from './SupportedCurrency';
export type UpdateExpenseRequest = {
    /**
     * Pending reply reviewed by the expense author.
     */
    approveSubmissionId?: string;
    /**
     * Ordered personal contributions in the expense currency. The first participant matches the primary payer. Omission keeps existing contributions. An empty array restores a single payer and removes the linked part debits. For multiple payments the total must equal amountMinor.
     */
    payments?: Array<ExpensePaymentPart>;
    paymentMethod?: PaymentMethod;
    amountMinor: number;
    /**
     * Required current trip participant who paid the expense.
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
     * Optional memo. Empty strings are normalized to null by the server.
     */
    memo: string | null;
    /**
     * Optional display title for general expenses. Empty strings are normalized to null by the server.
     */
    title?: string | null;
    /**
     * Same-day schedule item to link, or null to use tripPlaceId or clear the schedule link. When present, its place is authoritative.
     */
    scheduleItemId: string | null;
    /**
     * Trip-level place to link when scheduleItemId is null. For Day expense updates, null clears the linked place. For trip-level updates, omit or null to keep the existing linked place in this version.
     */
    tripPlaceId: string | null;
    /**
     * When provided, replaces the expense currency. Amount and split minor units are interpreted in this currency without FX conversion. Omit to keep the existing value.
     */
    currency?: SupportedCurrency;
    /**
     * When provided, replaces the expense category used for settlement analytics and row markers. Omit to keep the existing value.
     */
    expenseCategory?: ExpenseCategory;
    /**
     * When provided, replaces the expense kind. Omit to keep the existing value.
     */
    expenseKind?: ExpenseKind;
    /**
     * When provided, updates whether the expense is included in final settlement calculations. Omit to keep the existing value.
     */
    includeInSettlement?: boolean;
    /**
     * Optional private calculation input, stored as opaque text and never used for settlement arithmetic. Only the original author may send it; other users get 403. A non-blank value replaces the stored calculation and a blank string clears it. When omitted, the stored calculation is kept on edits that leave amountMinor, currency, and splits unchanged (for example title-only edits) and cleared when any of them change.
     */
    calculation?: string;
};
