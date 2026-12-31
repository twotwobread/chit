import test from 'node:test';
import assert from 'node:assert/strict';
import { balanceLabels, transactionActions, buildTransaction } from './wallet-ledger.ts';

test('only the requested currency supplies balances, including a signed shortage smaller than one dollar', () => {
  const rows = [{ currency: 'USD' as const, personalMinor: -3, fundMinor: 148 }];
  assert.deepEqual(balanceLabels(rows, 'USD'), ['−$0.03 부족', '$1.48']);
  assert.deepEqual(balanceLabels(rows, 'JPY'), ['0엔', '0엔']);
});

test('active participants can deposit and transfer, only the creator can adjust the fund', () => {
  assert.deepEqual(transactionActions(false, false, false), []);
  assert.deepEqual(transactionActions(true, true, true), []);
  assert.deepEqual(transactionActions(true, false, false), ['personalDeposit', 'fundDeposit', 'transfer']);
  assert.ok(transactionActions(true, true, false).includes('adjust'));
});

test('transaction requests target only caller or fund and use signed minor units', () => {
  for (const [action, kind, source, amount, expected] of [
    ['personalDeposit', 'deposit', 'personal', '2.50', 250],
    ['fundDeposit', 'deposit', 'fund', '2.50', 250],
    ['transfer', 'transfer', 'personal', '3.41', 341],
    ['adjust', 'adjust', 'fund', '-0.10', -10],
  ] as const) {
    assert.deepEqual(buildTransaction(action, amount, 'USD', 'same-id'), {
      requestId: 'same-id',
      kind,
      walletSource: source,
      amountMinor: expected,
      currency: 'USD',
    });
  }
  for (const invalid of ['0', '1.555', '-1']) assert.equal(buildTransaction('transfer', invalid, 'USD', 'id'), null);
  assert.equal(buildTransaction('adjust', '1.1', 'JPY', 'id'), null);
});

test('an ambiguous submission retains the exact payload and a second tap cannot start another write', async () => {
  const { WalletSubmission } = await import('./wallet-ledger.ts');
  const guard = new WalletSubmission<{ requestId: string; amount: number }>();
  const original = { requestId: 'first', amount: 1 };
  let reject!: (e: Error) => void;
  const first = guard.send(
    original,
    () =>
      new Promise<void>((_, fail) => {
        reject = fail;
      }),
    () => true,
  );
  assert.equal(
    await guard.send(
      original,
      () => assert.fail('double tap'),
      () => true,
    ),
    false,
  );
  reject(new Error('response lost'));
  await assert.rejects(first);
  assert.equal(guard.pending, original);
  assert.ok(
    await guard.send(
      { requestId: 'new', amount: 2 },
      async (body) => assert.equal(body, original),
      () => true,
    ),
  );
  assert.equal(guard.pending, null);
});

test('a pasted decimal comma is never silently multiplied into a larger deposit', () => {
  assert.equal(buildTransaction('fundDeposit', '1,25', 'EUR', 'id'), null);
  assert.equal(buildTransaction('fundDeposit', '1,250.25', 'USD', 'id')?.amountMinor, 125025);
});
