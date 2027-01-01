import test from 'node:test';
import assert from 'node:assert/strict';
import { receiptInbox, reviewHints } from './receipt-inbox';
const rows = new Map<string, string>();
const db = {
  getItem: async (k: string) => rows.get(k) ?? null,
  setItem: async (k: string, v: string) => {
    rows.set(k, v);
  },
};
const draft = {
  tripId: 't',
  id: '1',
  expiresAt: '2030-01-01T00:00:00Z',
  extraction: {
    merchantName: '충전',
    totalAmountMinor: 61000,
    currency: 'KRW',
    expenseDate: '2026-01-01',
    warnings: [],
  },
};
test('persists across screens; scopes by user and trip; repeated capture is idempotent', async () => {
  const q = receiptInbox(db, 'a', 't', () => 1);
  await Promise.all([q.add(draft), q.add({ ...draft, id: '2' }), q.add(draft)]);
  const all = await receiptInbox(db, 'a', 't', () => 2).list();
  assert.equal(all.length, 2);
  assert.equal((await receiptInbox(db, 'a', 's').list()).length, 0);
  assert.equal((await receiptInbox(db, 'b', 't').list()).length, 0);
  assert.deepEqual(reviewHints(draft, all), ['충전·환전 확인', '중복 확인']);
  await assert.rejects(q.add({ ...draft, tripId: 's' }));
  await q.remove('2');
  assert.equal((await q.list()).length, 1);
  await assert.rejects(q.add({ ...draft, expiresAt: 'invalid' }));
  assert.deepEqual(await receiptInbox(db, 'a', 't', () => Date.parse(draft.expiresAt)).list(), []);
});
test('corrupt data not overwritten on capture', async () => {
  const storage = { getItem: async () => '{', setItem: async () => assert.fail() };
  await assert.rejects(receiptInbox(storage, 'b', 't', () => 1).add(draft));
});
