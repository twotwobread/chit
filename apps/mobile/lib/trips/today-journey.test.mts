import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { DayExpenseListItem, GetDayScheduleItemsResponse } from '@i-um/api-contract';
import { buildTodayJourney } from './today-journey.ts';

test('today timeline follows visit order, shows empty/skipped visits and never combines currencies or other days', () => {
  const date = '2026-07-10';
  const itinerary = {
    day: { date },
    scheduleItems: [
      ['v1', '센소지', '2026-07-10T09:30:00Z', null],
      ['v2', '공원', null, null],
      ['v3', '카페', null, '2026-07-10T10:00:00Z'],
      ['v4', '센소지', null, null],
    ].map(([id, name, arrivedAt, skippedAt], i) => ({
      id,
      place: { name },
      startTime: null,
      endTime: null,
      itemOrder: i + 1,
      arrivedAt,
      skippedAt,
    })),
  } as GetDayScheduleItemsResponse;
  const expenses = [
    { id: '1', amountMinor: 300, currency: 'JPY', expenseKind: 'public_fund', expenseDate: date, scheduleItemId: 'v1' },
    { id: '2', amountMinor: 450, currency: 'USD', expenseKind: 'regular', expenseDate: date, scheduleItemId: 'v1' },
    { id: '3', amountMinor: 900, currency: 'JPY', expenseDate: '2026-07-09', scheduleItemId: 'v1' },
  ] as DayExpenseListItem[];
  const view = buildTodayJourney(itinerary, expenses);
  assert.equal(view.recent, '센소지');
  assert.equal(view.following, '센소지');
  assert.deepEqual(
    view.groups.map((v) => v.status),
    ['방문', '다음', '건너뜀', '예정'],
  );
  assert.equal(view.groups[0].subtotal, '300엔 · $4.50');
  assert.equal(view.groups[0].expenses.length, 2);
  assert.equal(view.groups[3].expenses.length, 0);
});
