/* generated using openapi-typescript-codegen -- do not edit */
/* istanbul ignore file */
/* tslint:disable */
/* eslint-disable */
import type { RefundAllocation } from './RefundAllocation';
import type { RefundConversion } from './RefundConversion';
export type ExpenseRefund = {
    /**
     * Stable client-generated operation UUID.
     */
    operationId: string;
    refundDate: string;
    receiverParticipantId: string;
    allocations: Array<RefundAllocation>;
    conversion?: RefundConversion;
};
