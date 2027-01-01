/**
 * Private flight memo kept only on this device.
 * The flight API has no memo field, so the memo is never uploaded or shown to other passengers.
 */
export const FLIGHT_PRIVATE_MEMO_MAX_LENGTH = 500;

export type FlightPrivateMemoStorage = {
  getItem: (key: string) => Promise<string | null>;
  setItem: (key: string, value: string) => Promise<void>;
  removeItem: (key: string) => Promise<void>;
};

export function flightPrivateMemoKey(input: { userId: string; tripId: string; flightId: string }): string | null {
  if (!input.userId || !input.tripId || !input.flightId) {
    return null;
  }
  return `chit.flight-private-memo.v1:${input.userId}:${input.tripId}:${input.flightId}`;
}

export function normalizeFlightPrivateMemo(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }
  return [...trimmed].slice(0, FLIGHT_PRIVATE_MEMO_MAX_LENGTH).join('');
}

export async function loadFlightPrivateMemo(storage: FlightPrivateMemoStorage, key: string): Promise<string> {
  return (await storage.getItem(key)) ?? '';
}

export async function saveFlightPrivateMemo(
  storage: FlightPrivateMemoStorage,
  key: string,
  value: string,
): Promise<string | null> {
  const memo = normalizeFlightPrivateMemo(value);
  if (memo) {
    await storage.setItem(key, memo);
  } else {
    await storage.removeItem(key);
  }
  return memo;
}
