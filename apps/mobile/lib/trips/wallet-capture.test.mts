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

test('explicit cash charges exactly the selected source and requires an idempotency key', () => {
  for (const kind of ['regular', 'public_fund'] as const) {
    const result = buildWalletCapture({ ...base, kind, paymentMethod: 'cash', requestId: 'tap-1' });
    assert.ok(result.ok);
    assert.equal(result.request.walletSource, kind === 'regular' ? 'personal' : 'fund');
    assert.equal(result.request.requestId, 'tap-1');
    assert.equal(result.request.paymentMethod, 'cash');
    assert.equal(buildWalletCapture({ ...base, kind, paymentMethod: 'cash' }).ok, false);
  }
});

test('card, pay and unknown payment stay off the wallet ledger', () => {
  for (const paymentMethod of ['card', 'pay', undefined] as const) {
    const result = buildWalletCapture({ ...base, itemId: null, paymentMethod });
    assert.ok(result.ok);
    assert.equal(result.request.paymentMethod, paymentMethod);
    assert.equal(result.request.walletSource, undefined);
    assert.equal(result.request.requestId, undefined);
    if (paymentMethod) assert.doesNotMatch(result.request.title ?? '', /현금/);
  }
});

test('wallet retries preserve the same request id for non-cash expenses without debiting cash', () => {
  for (const paymentMethod of ['pay', 'card'] as const) {
    const result = buildWalletCapture({ ...base, paymentMethod, requestId: 'retry-id' });
    assert.ok(result.ok);
    assert.equal(result.request.requestId, 'retry-id');
    assert.equal(result.request.walletSource, undefined);
  }
});

test('reviewed receipt saves the actual draft and edited place instead of the recent stop', () => {
  const receipt = { id: 'scan-42', name: '수정한 가게', tripPlaceId: 'place-7' };
  const result = buildWalletCapture({ ...base, receipt, date: '2026-07-09' });
  assert.ok(result.ok);
  assert.equal(result.request.receiptDraftId, receipt.id);
  assert.equal(result.request.scheduleItemId, null);
  assert.equal(result.request.tripPlaceId, receipt.tripPlaceId);
  assert.equal(result.request.title, receipt.name);
  assert.equal(result.request.expenseDate, '2026-07-09');
  assert.equal(buildWalletCapture({ ...base, receipt, date: '2026-02-31' }).ok, false);
});

test('lost expense response replays the confirmed receipt and wallet charge together', async () => {
  const { WalletSubmission } = await import('./wallet-ledger.ts');
  const result = buildWalletCapture({
    ...base,
    paymentMethod: 'cash',
    requestId: 'wallet-tap',
    receipt: { id: 'confirmed-draft', name: '직접 입력한 가게', tripPlaceId: null },
  });
  assert.ok(result.ok);
  const submission = new WalletSubmission<typeof result.request>();
  await assert.rejects(
    submission.send(
      result.request,
      async () => {
        throw new Error('lost response');
      },
      () => true,
    ),
  );
  await submission.send(
    { ...result.request, receiptDraftId: null },
    async (body) => {
      assert.equal(body, result.request);
      assert.equal(body.receiptDraftId, 'confirmed-draft');
      assert.equal(body.requestId, 'wallet-tap');
      assert.equal(body.walletSource, 'personal');
      assert.equal(body.title, '직접 입력한 가게');
    },
    () => true,
  );
});

test('wallet-backed expenses show a fixed cash label instead of offering rejected payment changes', async () => {
  const { readFileSync } = await import('node:fs');
  const edit = readFileSync(
    new URL('../../app/trips/[tripId]/days/[date]/expenses/[expenseId]/edit.tsx', import.meta.url),
    'utf8',
  );
  const parts = readFileSync(new URL('../trip-ui/ExpenseEditScreenParts.tsx', import.meta.url), 'utf8');
  assert.ok(edit.includes('walletLinked={!!state.expense.walletSource}'));
  assert.match(parts, /walletLinked \? \([\s\S]*지갑에 연결된 현금 지출[\s\S]*: \(\s*<PaymentMethodPicker/);
});
