/* generated using openapi-typescript-codegen -- do not edit */
/* istanbul ignore file */
/* tslint:disable */
/* eslint-disable */
import type { GeoPoint } from './GeoPoint';
import type { RoutePreviewMode } from './RoutePreviewMode';
export type CreateRoutePreviewRequest = {
    origin: GeoPoint;
    /**
     * Same-day source schedule item. Its stored coordinates must match origin.
     */
    originScheduleItemId?: string;
    mode?: RoutePreviewMode;
};
