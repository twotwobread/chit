import type { TripDefaultTravelMode } from '@i-um/api-contract';
import type { DayItineraryRowViewModel } from './day-itinerary';

type Place = Pick<DayItineraryRowViewModel, 'id' | 'googlePlaceId' | 'latitude' | 'longitude'>;

function coordinates(place: Place) {
  const { latitude, longitude } = place;
  if (
    !place.googlePlaceId ||
    typeof latitude !== 'number' ||
    typeof longitude !== 'number' ||
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    Math.abs(latitude) > 90 ||
    Math.abs(longitude) > 180
  )
    return null;
  return { latitude, longitude };
}

export function buildLeg(trip: string, day: string, mode: TripDefaultTravelMode, from: Place, to: Place) {
  const origin = coordinates(from);
  const destination = coordinates(to);
  if (!origin || !destination) return null;
  return {
    key: JSON.stringify([trip, day, mode, from.id, from.googlePlaceId, origin, to.id, to.googlePlaceId, destination]),
    destinationId: to.id,
    request: { origin, originScheduleItemId: from.id, mode },
  };
}

export const LEG_TTL_MS = 5 * 60_000;
export const legUnavailable = '이동 정보를 계산할 수 없어요';

export function createLegLoader(now = Date.now) {
  const cached = new Map<string, { label: string; expires: number }>();
  const pending = new Map<string, Promise<string>>();
  const waiting: Array<() => void> = [];
  let active = 0;

  async function run(key: string, fetch: () => Promise<string>) {
    if (active >= 2) await new Promise<void>((resolve) => waiting.push(resolve));
    else active++;
    try {
      const label = await fetch();
      cached.set(key, { label, expires: now() + LEG_TTL_MS });
      return label;
    } catch {
      cached.set(key, { label: legUnavailable, expires: now() + 30_000 });
      return legUnavailable;
    } finally {
      pending.delete(key);
      const next = waiting.shift();
      if (next) next();
      else active--;
    }
  }
  return (key: string, fetch: () => Promise<string>) => {
    for (const [id, result] of cached) if (result.expires <= now()) cached.delete(id);
    const hit = cached.get(key);
    if (hit) return Promise.resolve(hit.label);
    const shared = pending.get(key);
    if (shared) return shared;
    const result = run(key, fetch);
    pending.set(key, result);
    return result;
  };
}

export type LegLoader = ReturnType<typeof createLegLoader>;

export function buildDayLegs(trip: string, day: string, mode: TripDefaultTravelMode, items: Place[]) {
  return items.slice(1).map((to, index) => ({
    from: items[index].id,
    leg: buildLeg(trip, day, mode, items[index], to),
  }));
}
