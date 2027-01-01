import test from 'node:test';
import assert from 'node:assert/strict';
import { settlementBook } from './settlement-book';
const a = { displayName: '친구', participantId: 'hidden-a' },
  b = { displayName: '친구', participantId: 'hidden-b' };
const balance = {
  currency: 'USD',
  totalPaidMinor: 101,
  totalShareMinor: 101,
  balances: [
    { participant: a, paidMinor: 101, shareMinor: 51, netMinor: 50 },
    { participant: b, paidMinor: 0, shareMinor: 50, netMinor: -50 },
  ],
  suggestedTransfers: [{ fromParticipant: b, toParticipant: a, amountMinor: 50 }],
};
const settlement = { currencySummaries: [balance] };
const expense = {
  id: 'x',
  expenseDate: '2026-06-12',
  displayTitle: '=SUM(1)&<가게>',
  currency: 'USD',
  includeInSettlement: true,
  amountMinor: 101,
  payer: a,
  splits: [
    { participant: a, amountMinor: 51 },
    { participant: b, amountMinor: 50 },
  ],
  memo: 'secret',
};
test('book exports actual charges and shares as numbers, no personal data or formulas', () => {
  const xml = settlementBook(settlement, [
    expense,
    { ...expense, id: 'excluded', includeInSettlement: false, displayTitle: 'personal' },
  ]);
  assert.match(xml, /친구 \(2\)/);
  assert.match(xml, /ss:Type="Number">0.51</);
  assert.match(xml, /=SUM\(1\)&amp;&lt;가게&gt;/);
  assert.doesNotMatch(xml, /Formula|personal|hidden-|secret/);
  assert.equal(xml.match(/<Worksheet /g)?.length, 3);
});
test('reject incomplete or inconsistent breakdown instead of inventing balances', () => {
  for (const list of [[], [expense, expense], [{ ...expense, splits: [] }], [{ ...expense, payer: b }]]) {
    assert.throws(() => settlementBook(settlement, list));
  }
});
test('rejects stale group totals and missing suggested transfers', () => {
  for (const bad of [
    { ...balance, totalPaidMinor: 102 },
    { ...balance, suggestedTransfers: [] },
  ]) {
    assert.throws(() => settlementBook({ currencySummaries: [bad] }, [expense]));
  }
});
