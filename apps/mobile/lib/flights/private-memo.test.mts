import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  FLIGHT_PRIVATE_MEMO_MAX_LENGTH,
  flightPrivateMemoKey,
  loadFlightPrivateMemo,
  normalizeFlightPrivateMemo,
  saveFlightPrivateMemo,
  type FlightPrivateMemoStorage,
} from './private-memo';

function memoryStorage(): FlightPrivateMemoStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: async (key) => data.get(key) ?? null,
    setItem: async (key, value) => {
      data.set(key, value);
    },
    removeItem: async (key) => {
      data.delete(key);
    },
  };
}

describe('device-only private flight memo', () => {
  it('scopes the key to the signed-in user, trip and flight', () => {
    assert.equal(
      flightPrivateMemoKey({ userId: 'u1', tripId: 't1', flightId: 'f1' }),
      'chit.flight-private-memo.v1:u1:t1:f1',
    );
    assert.equal(flightPrivateMemoKey({ userId: '', tripId: 't1', flightId: 'f1' }), null);
  });

  it('trims, clears blanks and caps length', () => {
    assert.equal(normalizeFlightPrivateMemo('  창가 쪽 부탁  '), '창가 쪽 부탁');
    assert.equal(normalizeFlightPrivateMemo('   '), null);
    assert.equal(normalizeFlightPrivateMemo('가'.repeat(FLIGHT_PRIVATE_MEMO_MAX_LENGTH + 20))?.length, 500);
  });

  it('saves, loads and removes the memo without touching other keys', async () => {
    const storage = memoryStorage();
    storage.data.set('other', 'keep');
    const key = 'chit.flight-private-memo.v1:u1:t1:f1';

    assert.equal(await loadFlightPrivateMemo(storage, key), '');
    assert.equal(await saveFlightPrivateMemo(storage, key, ' 수하물 23kg '), '수하물 23kg');
    assert.equal(await loadFlightPrivateMemo(storage, key), '수하물 23kg');
    assert.equal(await saveFlightPrivateMemo(storage, key, ''), null);
    assert.equal(storage.data.has(key), false);
    assert.equal(storage.data.get('other'), 'keep');
  });
});
