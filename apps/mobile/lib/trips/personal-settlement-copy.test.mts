import assert from 'node:assert/strict';
import test from 'node:test';

import type { GetTripSettlementResponse } from '@i-um/api-contract';

import { buildPersonalSettlementCopyViewModel, findPersonalSettlementCopy } from './personal-settlement-copy';

const person = (participantId: string, displayName: string) => ({
  participantId,
  displayName,
  participantStatus: 'current' as const,
});

const balance = (participantId: string, displayName: string, netMinor: number) => ({
  participant: person(participantId, displayName),
  paidMinor: 0,
  shareMinor: 0,
  netMinor,
});

function settlementOf(currencySummaries: GetTripSettlementResponse['currencySummaries']): GetTripSettlementResponse {
  return { tripId: 'trip-secret-1', defaultCurrency: 'KRW', currencySummaries } as GetTripSettlementResponse;
}

const krw = settlementOf([
  {
    currency: 'KRW',
    totalPaidMinor: 90000,
    totalShareMinor: 90000,
    balances: [balance('p-a', '민수', 30000), balance('p-b', '지영', -20000), balance('p-c', '하늘', -10000)],
    suggestedTransfers: [
      { fromParticipant: person('p-b', '지영'), toParticipant: person('p-a', '민수'), amountMinor: 20000 },
      { fromParticipant: person('p-c', '하늘'), toParticipant: person('p-a', '민수'), amountMinor: 10000 },
    ],
  },
]);

test('Given group transfers, When building personal copy, Then each payer sees only their own transfer', () => {
  const vm = buildPersonalSettlementCopyViewModel(krw, '도쿄 여행');
  assert.deepEqual(
    vm.participants.map((p) => p.participantId),
    ['p-a', 'p-b', 'p-c'],
  );
  const jiyoung = findPersonalSettlementCopy(vm, 'p-b');
  assert.equal(
    jiyoung?.message,
    [
      '[칫] 도쿄 여행 정산 안내',
      '지영님 정산 내역이에요.',
      '보낼 돈',
      '· 민수님께 20,000원',
      '확인 후 송금 부탁드려요.',
    ].join('\n'),
  );
  assert.doesNotMatch(jiyoung?.message ?? '', /하늘|10,000원/, 'other people transfers stay private');
});

test('Given a recipient, When building personal copy, Then it lists who sends them what', () => {
  const minsu = findPersonalSettlementCopy(buildPersonalSettlementCopyViewModel(krw, '도쿄 여행'), 'p-a');
  assert.equal(
    minsu?.message,
    [
      '[칫] 도쿄 여행 정산 안내',
      '민수님 정산 내역이에요.',
      '받을 돈',
      '· 지영님에게서 20,000원',
      '· 하늘님에게서 10,000원',
      '송금을 받으면 확인해 주세요.',
    ].join('\n'),
  );
});

test('Given same display names, When building personal copy, Then participants stay distinct by id', () => {
  const settlement = settlementOf([
    {
      currency: 'KRW',
      totalPaidMinor: 0,
      totalShareMinor: 0,
      balances: [balance('p-1', '민수', 5000), balance('p-2', '민수', -5000), balance('p-3', '지영', 0)],
      suggestedTransfers: [
        { fromParticipant: person('p-2', '민수'), toParticipant: person('p-1', '민수'), amountMinor: 5000 },
      ],
    },
  ]);
  const vm = buildPersonalSettlementCopyViewModel(settlement, '여행');
  assert.deepEqual(
    vm.participants.map((p) => [p.participantId, p.label]),
    [
      ['p-1', '민수 (1)'],
      ['p-2', '민수 (2)'],
    ],
    'settled participant without transfers is not selectable',
  );
  assert.match(
    findPersonalSettlementCopy(vm, 'p-1')?.message ?? '',
    /민수 \(1\)님 정산[\s\S]*민수 \(2\)님에게서 5,000원/,
  );
  assert.match(findPersonalSettlementCopy(vm, 'p-2')?.message ?? '', /민수 \(2\)님 정산[\s\S]*민수 \(1\)님께 5,000원/);
});

test('Given multiple currencies, When building personal copy, Then each line keeps its own currency', () => {
  const settlement = settlementOf([
    {
      currency: 'KRW',
      totalPaidMinor: 0,
      totalShareMinor: 0,
      balances: [],
      suggestedTransfers: [
        { fromParticipant: person('p-b', '지영'), toParticipant: person('p-a', '민수'), amountMinor: 12000 },
      ],
    },
    {
      currency: 'USD',
      totalPaidMinor: 0,
      totalShareMinor: 0,
      balances: [],
      suggestedTransfers: [
        { fromParticipant: person('p-a', '민수'), toParticipant: person('p-b', '지영'), amountMinor: 1250 },
      ],
    },
  ]);
  const message = findPersonalSettlementCopy(buildPersonalSettlementCopyViewModel(settlement, '여행'), 'p-b')?.message;
  assert.match(message ?? '', /보낼 돈\n· 민수님께 12,000원/);
  assert.match(message ?? '', /받을 돈\n· 민수님에게서 \$12\.50/);
  assert.match(message ?? '', /확인 후 송금 부탁드려요\.$/);
});

test('Given personal copy, When inspecting text, Then no ids, links or raw data leak', () => {
  const vm = buildPersonalSettlementCopyViewModel(krw, '도쿄 여행');
  for (const { message } of vm.participants) {
    assert.doesNotMatch(message, /p-[abc]|trip-secret|https?:|\{|netMinor|amountMinor/);
  }
});

test('Given no usable transfers, When building personal copy, Then nothing is selectable', () => {
  const settlement = settlementOf([
    {
      currency: 'KRW',
      totalPaidMinor: 0,
      totalShareMinor: 0,
      balances: [balance('p-a', '민수', 0)],
      suggestedTransfers: [
        { fromParticipant: person('p-a', '민수'), toParticipant: person('p-a', '민수'), amountMinor: 100 },
        { fromParticipant: person('p-a', '민수'), toParticipant: person('p-b', '지영'), amountMinor: 0 },
      ],
    },
  ]);
  const vm = buildPersonalSettlementCopyViewModel(settlement, '여행');
  assert.deepEqual(vm.participants, []);
  assert.equal(findPersonalSettlementCopy(vm, 'p-a'), null);
  assert.equal(findPersonalSettlementCopy(vm, null), null);
});

test('Given blank names, When building personal copy, Then a neutral fallback label is used', () => {
  const settlement = settlementOf([
    {
      currency: 'KRW',
      totalPaidMinor: 0,
      totalShareMinor: 0,
      balances: [],
      suggestedTransfers: [
        { fromParticipant: person('p-a', '  '), toParticipant: person('p-b', ' 지영 '), amountMinor: 1000 },
      ],
    },
  ]);
  const vm = buildPersonalSettlementCopyViewModel(settlement, '  ');
  assert.deepEqual(
    vm.participants.map((p) => p.label),
    ['참여자', '지영'],
  );
  assert.match(findPersonalSettlementCopy(vm, 'p-a')?.message ?? '', /^\[칫\] 여행 정산 안내\n참여자님/);
});

test('does not generate a partial private instruction for unresolved historical transfers', () => {
  const settlement = settlementOf([
    {
      currency: 'KRW',
      totalPaidMinor: 10,
      totalShareMinor: 10,
      balances: [],
      suggestedTransfers: [
        {
          fromParticipant: person('a', '가'),
          toParticipant: { ...person('b', '나'), participantId: null },
          amountMinor: 5,
        },
      ],
    },
  ]);
  assert.deepEqual(buildPersonalSettlementCopyViewModel(settlement, '여행').participants, []);
});
test('개인별 산출 근거는 통화별 본인 부담과 선결제만 선택적으로 제시한다', () => {
  const data = structuredClone(krw);
  const group = data.currencySummaries[0];
  group.balances.forEach((row, i) => {
    row.paidMinor = [60000, 10000, 20000][i];
    row.shareMinor = 30000;
  });
  const copy = () => findPersonalSettlementCopy(buildPersonalSettlementCopyViewModel(data, '여행'), 'p-b');
  assert.doesNotMatch(copy()!.message, /부담액/);
  assert.match(copy()!.detailMessage!, /부담액 30,000원 · 결제액 10,000원/);
  assert.doesNotMatch(copy()!.detailMessage!, /60,000원|하늘|p-a|trip-secret/);
  group.balances[1].paidMinor++;
  assert.equal(copy()!.detailMessage, undefined);
});

test('Given a direct refund, When sharing the personal breakdown, Then it explains the unchanged transfer', () => {
  const data = settlementOf([
    {
      currency: 'KRW',
      totalPaidMinor: 80000,
      totalShareMinor: 80000,
      balances: [
        { ...balance('a', '민수', 50000), paidMinor: 100000, shareMinor: 50000 },
        { ...balance('b', '지영', -50000), paidMinor: -20000, shareMinor: 30000 },
      ],
      suggestedTransfers: [
        { fromParticipant: person('b', '지영'), toParticipant: person('a', '민수'), amountMinor: 50000 },
      ],
    },
  ]);
  const copy = () => findPersonalSettlementCopy(buildPersonalSettlementCopyViewModel(data, '여행'), 'b');
  assert.match(copy()!.message, /민수님께 50,000원/);
  assert.doesNotMatch(copy()!.message, /환불|부담액/);
  assert.match(copy()!.detailMessage!, /부담액 30,000원 \+ 결제액보다 더 돌려받은 금액 20,000원 = 보낼 돈 50,000원/);

  data.currencySummaries[0].suggestedTransfers[0].amountMinor--;
  assert.equal(copy()!.detailMessage, undefined);
});
