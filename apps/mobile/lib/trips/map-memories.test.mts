import assert from 'node:assert/strict';
import test from 'node:test';
import type { DayExpenseListItem } from '@i-um/api-contract';
import { groupPlaceMemories } from './map-memories';
const spend = (id: string, placeId: string | null = 'a', currency = 'JPY') =>
  ({
    id,
    scheduleItemId: id,
    amountMinor: 500,
    currency,
    place: { tripPlaceId: placeId, name: '카페', address: null },
  }) as DayExpenseListItem;
test('repeat visits share a place, duplicate rows count once and currencies stay separate', () => {
  const rows = groupPlaceMemories([spend('1'), spend('2'), spend('2'), spend('3', 'a', 'KRW'), spend('4', 'b')]);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].expenses.length, 3);
  assert.deepEqual(
    [...rows[0].totals],
    [
      ['JPY', 1000],
      ['KRW', 500],
    ],
  );
});
test('missing place IDs never collapse similarly named stops or treat a general expense as a visit', () => {
  const rows = groupPlaceMemories([
    spend('1', null),
    spend('2', null),
    { ...spend('3'), place: null, scheduleItemId: null },
  ]);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].address, null);
});
