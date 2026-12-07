import assert from 'node:assert/strict';
import test from 'node:test';
import { buildWalletCapture } from './wallet-capture.ts';
const base = {
  kind: 'regular' as const,
  amount: '850',
  currency: 'JPY' as const,
  date: '2026-07-10',
  dayId: 'day1',
  itemId: 'visit2',
  payer: 'me',
  participants: ['me', 'other'],
};
test('wallet entry needs only an amount, links recent visit without settling for someone else', () => {
  const result = buildWalletCapture(base);
  assert.ok(result.ok);
  assert.equal(result.request.amountMinor, 850);
  assert.equal(result.request.scheduleItemId, 'visit2');
  assert.equal(result.request.title, null);
  assert.deepEqual(result.request.participantIds, ['me']);
  assert.equal(result.request.includeInSettlement, false);
});
test('without an arrival a public fund spend is day-linked, not assigned to the next stop', () => {
  const result = buildWalletCapture({ ...base, itemId: null, kind: 'public_fund', amount: '4.99', currency: 'USD' });
  assert.ok(result.ok);
  assert.equal(result.request.scheduleItemId, null);
  assert.equal(result.request.tripDayId, 'day1');
  assert.ok(result.request.title);
  assert.equal(result.request.amountMinor, 499);
  assert.equal(result.request.expenseKind, 'public_fund');
  assert.deepEqual(result.request.participantIds, ['me', 'other']);
  assert.equal(result.request.includeInSettlement, false);
});
test('rejects invalid amounts and stale payer membership', () => {
  for (const changes of [{ amount: '-5' }, { amount: '0' }, { amount: '1.1' }, { payer: null }, { payer: 'removed' }])
    assert.equal(buildWalletCapture({ ...base, ...changes }).ok, false);
});
