/* generated using openapi-typescript-codegen -- do not edit */
/* istanbul ignore file */
/* tslint:disable */
/* eslint-disable */
import type { SubmissionItem } from './SubmissionItem';
export type ExpenseSubmission = {
    id: string;
    participantId: string;
    version: number;
    items: Array<SubmissionItem>;
    reason: string;
    status: 'pending' | 'approved' | 'rejected' | 'superseded';
    hasEvidence: boolean;
};
