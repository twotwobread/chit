import assert from 'node:assert/strict';
import test from 'node:test';

import { buildItemSharesPreview, createItemShareRow, type ItemShareRow } from './item-shares.ts';

const people = [
  { participantId: 'a', displayName: '민지' },
  { participantId: 'b', displayName: '준호' },
  { participantId: 'c', displayName: '서연' },
];

function row(name: string, price: string, quantities: Record<string, string>): ItemShareRow {
  return { ...createItemShareRow('r-' + name), name, priceInput: price, quantities };
}

test('allocates item price by integer quantities and defaults others to zero', () => {
  const preview = buildItemSharesPreview({
    currency: 'KRW',
    participants: people,
    sourceInput: '50,000',
    rows: [row('맥주', '9000', { a: '2', b: '1' })],
  });
  assert.equal(preview.ok, true);
  if (!preview.ok) return;
  assert.deepEqual(preview.amounts, { a: '6000', b: '3000', c: '0' });
  assert.equal(preview.itemizedMinor, 9000);
  assert.deepEqual(
    preview.totals.map((t) => t.amountMinor),
    [6000, 3000, 0],
  );
});

test('uses largest remainder so shares sum exactly to the item price', () => {
  const preview = buildItemSharesPreview({
    currency: 'KRW',
    participants: people,
    sourceInput: '10000',
    rows: [row('안주', '1000', { a: '1', b: '1', c: '1' })],
  });
  assert.equal(preview.ok, true);
  if (!preview.ok) return;
  const sum = preview.totals.reduce((acc, t) => acc + t.amountMinor, 0);
  assert.equal(sum, 1000);
  assert.deepEqual(preview.amounts, { a: '334', b: '333', c: '333' });
});

test('sums multiple rows and formats decimal currencies', () => {
  const preview = buildItemSharesPreview({
    currency: 'USD',
    participants: people,
    sourceInput: '30',
    rows: [row('Coffee', '4.50', { a: '1' }), row('Cake', '10', { a: '1', c: '3' })],
  });
  assert.equal(preview.ok, true);
  if (!preview.ok) return;
  assert.deepEqual(preview.amounts, { a: '7.00', b: '0.00', c: '7.50' });
});

test('ignores blank rows', () => {
  const preview = buildItemSharesPreview({
    currency: 'KRW',
    participants: people,
    sourceInput: '1000',
    rows: [row('', '', {}), row('물', '1000', { b: '1' })],
  });
  assert.equal(preview.ok, true);
});

test('rejects itemized sum over the receipt total', () => {
  const preview = buildItemSharesPreview({
    currency: 'KRW',
    participants: people,
    sourceInput: '5000',
    rows: [row('맥주', '6000', { a: '1' })],
  });
  assert.deepEqual(preview, { ok: false, error: '품목 합계가 영수증 총액보다 커요.' });
});

test('rejects invalid receipt total, price, quantities and rows without buyers', () => {
  const base = { currency: 'KRW' as const, participants: people };
  assert.equal(buildItemSharesPreview({ ...base, sourceInput: '', rows: [] }).ok, false);
  const badPrice = buildItemSharesPreview({ ...base, sourceInput: '1000', rows: [row('x', '1.5', { a: '1' })] });
  assert.deepEqual(badPrice, { ok: false, error: '품목 가격을 확인해 주세요.' });
  const badQty = buildItemSharesPreview({ ...base, sourceInput: '1000', rows: [row('x', '100', { a: '1.5' })] });
  assert.deepEqual(badQty, { ok: false, error: '수량은 0 이상의 정수로 입력해 주세요.' });
  const noBuyer = buildItemSharesPreview({ ...base, sourceInput: '1000', rows: [row('x', '100', { a: '0' })] });
  assert.deepEqual(noBuyer, { ok: false, error: '품목마다 산 사람의 수량을 입력해 주세요.' });
  const empty = buildItemSharesPreview({ ...base, sourceInput: '1000', rows: [row('', '', {})] });
  assert.deepEqual(empty, { ok: false, error: '품목을 하나 이상 입력해 주세요.' });
});

test('ignores quantities for unknown participants', () => {
  const preview = buildItemSharesPreview({
    currency: 'KRW',
    participants: people,
    sourceInput: '1000',
    rows: [row('x', '100', { a: '1', ghost: '5' })],
  });
  assert.equal(preview.ok, true);
  if (!preview.ok) return;
  assert.deepEqual(preview.amounts, { a: '100', b: '0', c: '0' });
});

test('same member gets rounding unit after reordering the list', () => {
  const result = buildItemSharesPreview({
    currency: 'KRW',
    participants: [...people].reverse(),
    sourceInput: '1000',
    rows: [row('간식', '1000', { a: '1', b: '1', c: '1' })],
  });
  assert.ok(result.ok);
  assert.equal(result.amounts.a, '334');
});
