/* generated using openapi-typescript-codegen -- do not edit */
/* istanbul ignore file */
/* tslint:disable */
/* eslint-disable */
import type { SubmissionItem } from './SubmissionItem';
export type ExpenseSubmissionInput = {
    id: string;
    previousId?: string;
    version: number;
    items: Array<SubmissionItem>;
    reason: string;
    /**
     * Base64 JPEG of at most 1 MiB.
     */
    evidence?: string;
};
