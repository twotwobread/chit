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
  assert.doesNotMatch(xml, /SUM/);
  assert.match(settlementBook(settlement, [expense], [expense.id]), /=SUM\(1\)&amp;&lt;가게&gt;/);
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
test('선택한 지출의 품목과 증빙 유무만 추가하며 기본은 비공개', () => {
  const people = [a, b].map((p) => ({ participantId: p.participantId, amountInput: '0.50' }));
  const mixed = {
    people,
    sourceCurrency: 'USD',
    sourceInput: '1.01',
    adjusted: false,
    items: [{ key: '0', name: '개인 간식', priceInput: '1.00', quantities: { 'hidden-a': '1', 'hidden-b': '1' } }],
  };
  const row = { ...expense, calculation: JSON.stringify({ version: 1, mixed }), receipt: { exists: true } };
  assert.doesNotMatch(settlementBook(settlement, [row]), /개인 간식|증빙 목록/);
  const xml = settlementBook(settlement, [row], ['x']);
  assert.match(xml, /개인 간식/);
  assert.match(xml, /증빙 목록/);
  assert.doesNotMatch(xml, /hidden-|secret/);
});
test('공금 지출과 음수 잔액은 선택해야 포함하며 개인 지갑은 제외한다', () => {
  const fund = { ...expense, includeInSettlement: false, id: 'y', displayTitle: '공금 택시', walletSource: 'fund' };
  const personal = { ...fund, id: 'z', displayTitle: '개인 식사', walletSource: 'personal' };
  const list = [expense, fund, personal];
  assert.doesNotMatch(settlementBook(settlement, list), /공금 택시|개인 식사/);
  const xml = settlementBook(settlement, list, [], [{ currency: 'USD', fundMinor: -23, personalMinor: 92813 }]);
  assert.match(xml, /공금 택시/);
  assert.match(xml, />-0.23</);
  assert.doesNotMatch(xml, /개인 식사|928.13/);
});
test('공금 입금과 이체를 지출과 구별하고 시점이 다른 지출과 잔액은 거부한다', () => {
  const list = [expense, { ...expense, includeInSettlement: false, id: 'f', walletSource: 'fund' }];
  const fund = {
    currency: 'USD',
    fundMinor: -23,
    fundDepositMinor: 70,
    fundTransferMinor: 10,
    fundAdjustmentMinor: -2,
  };
  const xml = settlementBook(settlement, list, [], [fund]);
  assert.match(xml, /공금 입금/);
  assert.match(xml, /개인 지갑에서 이체/);
  assert.match(xml, /잔액 조정/);
  assert.throws(() => settlementBook(settlement, list, [], [{ ...fund, fundMinor: 0 }]));
  assert.throws(() => settlementBook(settlement, list, [], []));
});

test('검산 시 한 영수증의 각 결제분을 실제 지급인에게 반영한다', () => {
  const mixed = {
    ...expense,
    payments: [
      { participantId: a.participantId, amountMinor: 61, paymentMethod: 'cash' },
      { participantId: b.participantId, amountMinor: 40, paymentMethod: 'card' },
    ],
  };
  const totals = {
    ...balance,
    balances: [
      { participant: a, paidMinor: 61, shareMinor: 51, netMinor: 10 },
      { participant: b, paidMinor: 40, shareMinor: 50, netMinor: -10 },
    ],
    suggestedTransfers: [{ fromParticipant: b, toParticipant: a, amountMinor: 10 }],
  };
  const xml = settlementBook({ currencySummaries: [totals] }, [mixed]);
  assert.match(xml, /친구 0\.61, 친구 \(2\) 0\.40/);
  assert.throws(() => settlementBook(settlement, [mixed]));
});

test('부분 환불을 수령자와 부담 대상에서 한 번씩 차감한다', () => {
  const row = {
    ...expense,
    refunds: [
      {
        refundDate: '2026-06-13',
        receiverParticipantId: a.participantId,
        allocations: [{ participantId: b.participantId, item: '간식', amountMinor: 20 }],
      },
    ],
  };
  const after = {
    ...balance,
    totalPaidMinor: 81,
    totalShareMinor: 81,
    balances: [
      { participant: a, paidMinor: 81, shareMinor: 51, netMinor: 30 },
      { participant: b, paidMinor: 0, shareMinor: 30, netMinor: -30 },
    ],
    suggestedTransfers: [{ fromParticipant: b, toParticipant: a, amountMinor: 30 }],
  };
  const book = settlementBook({ currencySummaries: [after] }, [row], ['x']);
  assert.match(book, /간식 환불/);
  assert.match(book, />-0.20</);
  assert.throws(() => settlementBook(settlement, [row]));
});

test('stored timestamps, undated legacy transactions and a stale fund balance', async () => {
  const { fundReview } = await import('./fund-review');
  const createdAt = '2026-06-12T18:00:00Z';
  const list = [expense, { ...expense, includeInSettlement: false, id: 'f', createdAt, walletSource: 'fund' }];
  const fund = {
    currency: 'USD',
    fundMinor: 46,
    fundEntries: [
      { kind: 'deposit', amountMinor: 140, recordedAt: null },
      { kind: 'transfer', amountMinor: 10, recordedAt: '2026-06-12T12:00:00Z' },
      { kind: 'adjust', amountMinor: -3, recordedAt: '2026-06-12T20:00:00Z' },
    ],
  };
  const review = fundReview(fund, list);
  assert.equal(review.difference, 0);
  assert.deepEqual(
    review.rows.map((r) => r.minor),
    [10, -101, -3, 140],
  );
  assert.equal(review.rows[3].when, '기록 시각 없음');
  assert.equal(fundReview({ ...fund, fundMinor: 49 }, list).difference, -3);
  assert.match(settlementBook(settlement, list, [], [fund]), /기록 시각 없음/);
  assert.throws(() => settlementBook(settlement, list, [], [{ ...fund, fundMinor: 49 }]));
});

test('fund-only ledger can be reviewed and saved before settlement expenses exist', () => {
  const fund = {
    currency: 'USD',
    fundMinor: 500,
    fundEntries: [{ kind: 'deposit', amountMinor: 500, recordedAt: null }],
  };
  assert.match(settlementBook({ currencySummaries: [] }, [], [], [fund]), /공금 입금/);
});
