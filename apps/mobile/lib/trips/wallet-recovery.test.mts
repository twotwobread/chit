import test from 'node:test';
import assert from 'node:assert/strict';
import { walletJournal } from './wallet-recovery';
const request = {
  type: 'transaction',
  body: { requestId: 'key', kind: 'deposit', walletSource: 'fund', currency: 'KRW', amountMinor: 900 },
} as const;
function fixture() {
  const rows = new Map<string, string>();
  const store = {
    getItem: async (k: string) => rows.get(k) ?? null,
    setItem: async (k: string, v: string) => {
      rows.set(k, v);
    },
    removeItem: async (k: string) => {
      rows.delete(k);
    },
  };
  return (user = 'a', trip = '1') => walletJournal(store, user, trip, () => true);
}
test('restart after timeout keeps one original wallet instruction private and replays once', async () => {
  const journal = fixture();
  await assert.rejects(
    journal().send(request, async () => {
      throw new Error('timeout');
    }),
  );
  assert.equal(await journal('b').read(), null);
  assert.equal(await journal('a', '2').read(), null);
  assert.deepEqual(await journal().read(), request);
  await assert.rejects(
    journal().send({ ...request, body: { ...request.body, requestId: 'different' } }, async () => assert.fail()),
  );
  await journal().send(request, async (saved) => assert.deepEqual(saved, request));
  assert.equal(await journal().read(), null);
});
test('parallel attempts cannot replace the in-flight wallet instruction', async () => {
  const journal = fixture();
  let count = 0;
  const write = async () => {
    count++;
    await new Promise((resolve) => setTimeout(resolve, 10));
  };
  const results = await Promise.allSettled([journal().send(request, write), journal().send(request, write)]);
  assert.equal(count, 1);
  assert.equal(results.filter((x) => x.status === 'fulfilled').length, 1);
});

test('corrupt data can be explicitly discarded without deleting a newer valid request', async () => {
  let value: string | null = '{';
  const journal = walletJournal(
    {
      getItem: async () => value,
      setItem: async (_, data) => {
        value = data;
      },
      removeItem: async () => {
        value = null;
      },
    },
    'user',
    'trip',
    () => true,
  );
  await assert.rejects(journal.read());
  assert.equal(value, '{');
  await journal.discardDamaged();
  assert.equal(await journal.read(), null);
  value = JSON.stringify(request);
  await journal.discardDamaged();
  assert.deepEqual(await journal.read(), request);
});
