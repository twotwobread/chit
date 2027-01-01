import test from 'node:test';
import assert from 'node:assert/strict';
import { packCalculation, unpackCalculation } from './calculation.ts';

const fx = { currency: 'TWD', amount: '3419', won: '165583', basis: 'charge' } as const;
const people = ['233', '824', '439', '918'].map((amountInput, i) => ({ amountInput, participantId: String(i) }));
const mixed = { sourceCurrency: 'TWD' as const, sourceInput: '3419', adjusted: false, people, items: [] };
const expense = {
  currency: 'KRW' as const,
  amountMinor: 165583,
  splits: [23452, 52075, 33429, 56627].map((amountMinor, i) => ({ participantId: String(i), amountMinor })),
};
test('원화와 혼합 분할을 재검산하고 변경된 부담액은 복원하지 않는다', () => {
  const raw = packCalculation({ fx, mixed }, expense);
  assert.ok(raw);
  assert.deepEqual(unpackCalculation(raw, expense), { fx, mixed });
  assert.equal(unpackCalculation(raw, { ...expense, amountMinor: 12 }), undefined);
  assert.deepEqual(unpackCalculation(raw, { ...expense, splits: [] }), { fx });
  assert.equal(unpackCalculation('{', expense), undefined);
});
test('품목을 다시 계산해 개인 금액과 다르면 품목을 버린다', () => {
  const row = { key: 'a', name: '쿠키', priceInput: '233', quantities: { '0': '1' } };
  const snapshot = { mixed: { ...mixed, items: [row] } };
  const raw = packCalculation(snapshot, expense);
  assert.deepEqual(unpackCalculation(raw, expense)?.mixed?.items, []);
});
