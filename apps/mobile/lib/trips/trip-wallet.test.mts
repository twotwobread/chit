import assert from 'node:assert/strict';
import test from 'node:test';
import { groupVisitExpenses, isWalletSwipe } from './trip-wallet.ts';

test('groups multiple spends for a visit, not for a shared place name, retaining unlinked entries', () => {
  const visits = [
    { id: 'a', name: '센소지' },
    { id: 'b', name: '센소지' },
  ];
  const expenses = [
    { scheduleItemId: 'a', n: 1 },
    { scheduleItemId: 'a', n: 2 },
    { scheduleItemId: 'b', n: 3 },
    { scheduleItemId: null, n: 4 },
    { scheduleItemId: 'removed', n: 5 },
  ];
  const groups = groupVisitExpenses(visits, expenses);
  assert.deepEqual(
    groups.map((g) => [g.id, g.expenses.map((e) => e.n)]),
    [
      ['a', [1, 2]],
      ['b', [3]],
      [null, [4, 5]],
    ],
  );
});
test('wallet swipe excludes taps, downward pulls and horizontal tab travel', () => {
  assert.equal(isWalletSwipe(3, -42), true);
  for (const [x, y] of [
    [0, 0],
    [0, -8],
    [45, -36],
    [0, 40],
  ])
    assert.equal(isWalletSwipe(x, y), false);
});
