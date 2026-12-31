import { useEffect, useMemo, useState } from 'react';
import type { TripDefaultTravelMode } from '@i-um/api-contract';
import type { DayItineraryViewModel } from '../trips/day-itinerary';
import { buildDayLegs, type LegLoader, legUnavailable } from '../trips/itinerary-leg';
import { createRoutePreview } from '../trips/itinerary-api';
import { formatDistance, formatDuration } from '../trips/today-route-preview';
import { travelModeDisplayLabel } from '../trips/travel-mode';

export function useItineraryLegLabels(
  load: LegLoader,
  tripId: string | undefined,
  day: string | undefined,
  mode: TripDefaultTravelMode,
  model: DayItineraryViewModel,
  paused: boolean,
) {
  const [labels, setLabels] = useState<Record<string, string>>({});
  const legs = useMemo(() => {
    if (!tripId || !day || model.status !== 'success') return [];
    return buildDayLegs(tripId, day, mode, model.items);
  }, [tripId, day, mode, model]);

  useEffect(() => {
    if (!tripId || !day || paused || !legs.length) return;
    let cancelled = false;
    let index = 0;
    async function worker(trip: string, date: string) {
      while (!cancelled && index < legs.length) {
        const { leg } = legs[index++];
        if (!leg) continue;
        const label = await load(leg.key, async () => {
          const { summary } = await createRoutePreview(trip, date, leg.destinationId, leg.request);
          return `이동 ${formatDistance(summary.distanceMeters)} · ${travelModeDisplayLabel(mode)} ${formatDuration(summary.durationSeconds)}`;
        });
        if (!cancelled) setLabels((current) => ({ ...current, [leg.key]: label }));
      }
    }
    const timer = setTimeout(() => {
      void worker(tripId, day);
      void worker(tripId, day);
    }, 150);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [tripId, day, load, legs, mode, paused]);

  return new Map(legs.map(({ from, leg }) => [from, leg ? (labels[leg.key] ?? '이동 정보 확인 중') : legUnavailable]));
}
