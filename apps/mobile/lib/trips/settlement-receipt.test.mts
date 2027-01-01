import assert from 'node:assert/strict';
import test from 'node:test';

import type { DayExpenseListItem, GetTripSettlementResponse, SupportedCurrency } from '@i-um/api-contract';

import { selectSettlementEvidence } from './settlement-evidence';
import { buildSettlementReceiptViewModel, resolveLedgerClosed } from './settlement-receipt';

function person(id: string, displayName: string) {
  return { participantId: id, displayName, source: 'live' as const };
}

function expense(
  overrides: Partial<DayExpenseListItem> & {
    id: string;
    amountMinor: number;
    payer: DayExpenseListItem['payer'];
    splits: DayExpenseListItem['splits'];
  },
): DayExpenseListItem {
  return {
    anchorType: 'trip',
    tripDayId: null,
    scheduleItemId: null,
    expenseDate: '2026-12-31',
    displayTitle: '지출',
    place: null,
    currency: 'KRW',
    expenseCategory: 'food',
    expenseKind: 'regular',
    clientMutationId: null,
    splitPolicy: 'equal',
    includeInSettlement: true,
    receipt: { status: 'none' } as DayExpenseListItem['receipt'],
    createdAt: '2026-12-31T10:00:00Z',
    ...overrides,
  } as DayExpenseListItem;
}

function split(order: number, participant: ReturnType<typeof person>, amountMinor: number) {
  return { splitOrder: order, participant, amountMinor } as DayExpenseListItem['splits'][number];
}

const me = person('p-me', '나');
const minji = person('p-minji', '민지');
const junho = person('p-junho', '준호');

function snapshot(p: ReturnType<typeof person>) {
  return { participantId: p.participantId, displayName: p.displayName, participantStatus: 'current' } as const;
}

function threePersonSettlement(): GetTripSettlementResponse {
  return {
    tripId: 'trip-1',
    defaultCurrency: 'KRW',
    currencySummaries: [
      {
        currency: 'KRW',
        totalPaidMinor: 60000,
        totalShareMinor: 60000,
        balances: [
          { participant: snapshot(me), paidMinor: 42000, shareMinor: 14000, netMinor: 28000 },
          { participant: snapshot(minji), paidMinor: 18000, shareMinor: 23000, netMinor: -5000 },
          { participant: snapshot(junho), paidMinor: 0, shareMinor: 23000, netMinor: -23000 },
        ],
        suggestedTransfers: [
          { fromParticipant: snapshot(junho), toParticipant: snapshot(me), amountMinor: 23000 },
          { fromParticipant: snapshot(minji), toParticipant: snapshot(me), amountMinor: 5000 },
        ],
      },
    ],
  };
}

function threePersonExpenses(): DayExpenseListItem[] {
  return [
    expense({
      id: 'dinner',
      displayTitle: '저녁 식사',
      amountMinor: 42000,
      payer: me,
      splits: [split(1, me, 14000), split(2, minji, 14000), split(3, junho, 14000)],
    }),
    expense({
      id: 'taxi',
      displayTitle: '택시',
      expenseCategory: 'transport',
      amountMinor: 18000,
      payer: minji,
      splits: [split(1, minji, 9000), split(2, junho, 9000)],
    }),
    expense({
      id: 'personal',
      displayTitle: '개인 기념품',
      amountMinor: 1200,
      payer: me,
      includeInSettlement: false,
      splits: [split(1, me, 1200)],
    }),
  ];
}

test('three-person receipt keeps server basis and lists payer, shares, and share total per expense', () => {
  const vm = buildSettlementReceiptViewModel({
    ledgerClosed: false,
    settlement: threePersonSettlement(),
    expenses: threePersonExpenses(),
  });

  assert.equal(vm.emptyNotice, null, 'nothing-to-send notice only when no transfers');
  assert.equal(vm.sections.length, 1);
  const krw = vm.sections[0];
  assert.equal(krw.currency, 'KRW');
  assert.deepEqual(
    krw.basisRows.map((row) => [row.key, row.amountLabel]),
    [
      ['total', '61,200원'],
      ['excluded', '−1,200원'],
      ['target', '60,000원'],
    ],
  );
  assert.equal(krw.receipts.length, 2);
  const dinner = krw.receipts[0];
  assert.equal(dinner.title, '저녁 식사');
  assert.equal(dinner.amountLabel, '42,000원');
  assert.equal(dinner.payerName, '나');
  assert.deepEqual(
    dinner.shareRows.map((row) => [row.displayName, row.amountLabel]),
    [
      ['나', '14,000원'],
      ['민지', '14,000원'],
      ['준호', '14,000원'],
    ],
  );
  assert.equal(dinner.shareTotalLabel, '42,000원');
  const taxi = krw.receipts[1];
  assert.equal(taxi.title, '택시');
  assert.equal(taxi.payerName, '민지');
  assert.deepEqual(
    taxi.shareRows.map((row) => [row.displayName, row.amountLabel]),
    [
      ['민지', '9,000원'],
      ['준호', '9,000원'],
    ],
    'only actual split participants appear; no guessed zero rows',
  );
  assert.equal(taxi.shareTotalLabel, '18,000원');
  assert.equal(krw.excludedGroup?.countLabel, '1건');
  assert.equal(krw.excludedGroup?.title, '개인 지출 · 제외', 'payer-only split is a personal expense');
  assert.equal(krw.excludedGroup?.amountLabel, '1,200원');
  assert.deepEqual(
    krw.excludedGroup?.rows.map((row) => [row.title, row.payerName, row.kindLabel, row.amountLabel]),
    [['개인 기념품', '나', '개인 지출', '1,200원']],
  );
  assert.deepEqual(
    krw.people.map((row) => [row.displayName, row.netLabel, row.netAmountLabel]),
    [
      ['나', '받을 금액', '+28,000원'],
      ['민지', '보낼 금액', '−5,000원'],
      ['준호', '보낼 금액', '−23,000원'],
    ],
  );
  assert.deepEqual(
    krw.people.map((row) => [row.displayName, row.paidAmountLabel, row.shareAmountLabel]),
    [
      ['나', '42,000원', '14,000원'],
      ['민지', '18,000원', '23,000원'],
      ['준호', '0원', '23,000원'],
    ],
  );
  assert.deepEqual(
    krw.transfers.map((row) => [row.fromName, row.toName, row.amountLabel]),
    [
      ['준호', '나', '23,000원'],
      ['민지', '나', '5,000원'],
    ],
  );
  assert.equal(vm.canShare, true);
});

test('only-excluded ledger shows nothing to settle with a ledger check guidance', () => {
  const vm = buildSettlementReceiptViewModel({
    ledgerClosed: false,
    settlement: { tripId: 'trip-1', defaultCurrency: 'KRW', currencySummaries: [] },
    expenses: [
      expense({ id: 'park', amountMinor: 1200, payer: me, includeInSettlement: false, splits: [split(1, me, 1200)] }),
    ],
  });

  assert.equal('eyebrow' in vm.hero, false, '이번 여행에서 was removed by the user');
  assert.equal(vm.hero.title, '정산할 돈이 없어요');
  assert.equal(vm.emptyNotice, '개인 지출만 있어 송금할 금액이 없어요.');
  assert.equal(vm.canShare, false);
  assert.equal(vm.sections[0].excludedGroup?.rows[0].kindLabel, '개인 지출');
  assert.equal(vm.sections.length, 1);
  assert.deepEqual(
    vm.sections[0].basisRows.map((row) => [row.key, row.amountLabel]),
    [
      ['total', '1,200원'],
      ['excluded', '−1,200원'],
      ['target', '0원'],
    ],
  );
  assert.equal(vm.sections[0].receipts.length, 0);
});

test('shared excluded expenses are not called personal and empty notices follow real data', () => {
  const shared = buildSettlementReceiptViewModel({
    ledgerClosed: false,
    settlement: { tripId: 'trip-1', defaultCurrency: 'KRW', currencySummaries: [] },
    expenses: [
      expense({
        id: 'onsite',
        amountMinor: 3000,
        payer: me,
        includeInSettlement: false,
        splits: [split(1, me, 1500), split(2, minji, 1500)],
      }),
    ],
  });
  assert.equal(shared.sections[0].excludedGroup?.title, '정산 제외 지출');
  assert.equal(shared.sections[0].excludedGroup?.rows[0].kindLabel, '현장 정산 완료');
  assert.equal(shared.emptyNotice, '정산 제외 지출만 있어 송금할 금액이 없어요.');

  const none = buildSettlementReceiptViewModel({
    ledgerClosed: false,
    settlement: { tripId: 'trip-1', defaultCurrency: 'KRW', currencySummaries: [] },
    expenses: [],
  });
  assert.equal(none.emptyNotice, '아직 기록한 지출이 없어요.');
});

test('currencies stay separate and are never summed together', () => {
  const usd = (currency: SupportedCurrency) => currency;
  const vm = buildSettlementReceiptViewModel({
    ledgerClosed: false,
    settlement: {
      tripId: 'trip-1',
      defaultCurrency: 'KRW',
      currencySummaries: [
        {
          currency: 'KRW',
          totalPaidMinor: 10000,
          totalShareMinor: 10000,
          balances: [
            { participant: snapshot(me), paidMinor: 10000, shareMinor: 5000, netMinor: 5000 },
            { participant: snapshot(minji), paidMinor: 0, shareMinor: 5000, netMinor: -5000 },
          ],
          suggestedTransfers: [{ fromParticipant: snapshot(minji), toParticipant: snapshot(me), amountMinor: 5000 }],
        },
        {
          currency: usd('USD'),
          totalPaidMinor: 2000,
          totalShareMinor: 2000,
          balances: [
            { participant: snapshot(me), paidMinor: 0, shareMinor: 1000, netMinor: -1000 },
            { participant: snapshot(minji), paidMinor: 2000, shareMinor: 1000, netMinor: 1000 },
          ],
          suggestedTransfers: [{ fromParticipant: snapshot(me), toParticipant: snapshot(minji), amountMinor: 1000 }],
        },
      ],
    },
    expenses: [
      expense({ id: 'k', amountMinor: 10000, payer: me, splits: [split(1, me, 5000), split(2, minji, 5000)] }),
      expense({
        id: 'u',
        currency: 'USD',
        amountMinor: 2000,
        payer: minji,
        splits: [split(1, me, 1000), split(2, minji, 1000)],
      }),
    ],
  });

  assert.deepEqual(
    vm.sections.map((section) => [section.currency, section.basisRows[0].amountLabel]),
    [
      ['KRW', '10,000원'],
      ['USD', '$20.00'],
    ],
  );
  assert.equal(vm.currencyNotice, '환율 변환 없이 KRW, USD 금액을 각각 계산해 보여줘요.');
  assert.equal(vm.canShare, true);
});

test('missing expense list keeps server settlement and does not guess receipt rows', () => {
  const vm = buildSettlementReceiptViewModel({
    ledgerClosed: false,
    settlement: threePersonSettlement(),
    expenses: null,
  });

  assert.equal(vm.receiptsAvailable, false);
  const krw = vm.sections[0];
  assert.equal(krw.receipts.length, 0);
  assert.equal(krw.excludedGroup, null);
  assert.deepEqual(
    krw.basisRows.map((row) => [row.key, row.amountLabel]),
    [['target', '60,000원']],
  );
  assert.equal(krw.people.length, 3);
  assert.equal(vm.canShare, true);
  assert.equal(vm.emptyNotice, null);
});

test('transfer and balance evidence follows participant IDs in included receipts of this currency', () => {
  const other = person('other', '민지');
  const expenses = [
    ...threePersonExpenses(),
    expense({ id: 'namesake', payer: other, splits: [split(1, other, 1), split(2, me, 0)], amountMinor: 1 }),
    expense({ id: 'paid-only', payer: minji, splits: [split(1, other, 1)], amountMinor: 1 }),
    expense({ id: 'usd', currency: 'USD', payer: me, splits: [split(1, minji, 1)], amountMinor: 1 }),
  ];
  const section = buildSettlementReceiptViewModel({
    ledgerClosed: false,
    expenses,
    settlement: threePersonSettlement(),
  }).sections[0];
  const ids = (people: (string | null)[]) => selectSettlementEvidence(section.receipts, people).map((row) => row.id);
  assert.deepEqual(ids([section.people[0].participantId]), ['dinner']);
  assert.deepEqual(ids([section.people[1].participantId]), ['dinner', 'taxi', 'paid-only']);
  const transfer = section.transfers[1];
  assert.deepEqual(ids([transfer.fromId, transfer.toId]), ['dinner', 'taxi', 'paid-only']);
  assert.deepEqual(ids([null]), []);
});

test('excluded public fund retains its kind even for a payer-only split', () => {
  const fund = expense({
    id: 'fund',
    expenseKind: 'public_fund',
    includeInSettlement: false,
    payer: me,
    amountMinor: 300,
    splits: [split(1, me, 300)],
  });
  const section = buildSettlementReceiptViewModel({
    ledgerClosed: false,
    expenses: [fund],
    settlement: threePersonSettlement(),
  }).sections[0];
  assert.equal(section.excludedGroup?.rows[0].kindLabel, '공금 지출');
});

test('currency notice includes currencies with only excluded expenses', () => {
  const vm = buildSettlementReceiptViewModel({
    ledgerClosed: false,
    settlement: threePersonSettlement(),
    expenses: [
      expense({
        id: 'usd',
        currency: 'USD',
        includeInSettlement: false,
        payer: me,
        amountMinor: 5,
        splits: [split(1, me, 5)],
      }),
    ],
  });
  assert.equal(vm.currencyNotice, '환율 변환 없이 KRW, USD 금액을 각각 계산해 보여줘요.');
});

test('completed or unverified ledger keeps the original 50,000 won calculation without enabling a second request', () => {
  const settlement: GetTripSettlementResponse = {
    tripId: 'trip-1',
    defaultCurrency: 'KRW',
    currencySummaries: [
      {
        currency: 'KRW',
        totalPaidMinor: 100000,
        totalShareMinor: 100000,
        balances: [
          { participant: snapshot(me), paidMinor: 100000, shareMinor: 50000, netMinor: 50000 },
          { participant: snapshot(minji), paidMinor: 0, shareMinor: 50000, netMinor: -50000 },
        ],
        suggestedTransfers: [{ fromParticipant: snapshot(minji), toParticipant: snapshot(me), amountMinor: 50000 }],
      },
    ],
  };
  const receipt = (ledgerClosed: boolean | null) =>
    buildSettlementReceiptViewModel({ settlement, expenses: null, ledgerClosed });
  const open = receipt(false);
  assert.equal(open.canShare, true);
  assert.equal(open.sections[0].transfers[0].amountLabel, '50,000원');
  for (const closed of [true, null]) {
    const result = receipt(closed);
    assert.equal(result.canShare, false);
    assert.deepEqual(result.sections, open.sections);
    assert.match(result.emptyNotice ?? '', /내 정산/);
  }
});

test('legacy trips can share only when detail explicitly confirms an open ledger', () => {
  const canShare = (hasEvent: boolean, detail: boolean | undefined, preview: boolean | null) =>
    buildSettlementReceiptViewModel({
      settlement: threePersonSettlement(),
      expenses: null,
      ledgerClosed: resolveLedgerClosed(hasEvent, detail, preview),
    }).canShare;
  assert.equal(canShare(false, false, null), true);
  assert.equal(canShare(false, undefined, null), false);
  assert.equal(canShare(false, true, null), false);
  assert.equal(canShare(true, false, null), false);
  assert.equal(canShare(true, false, true), false);
  assert.equal(canShare(true, true, false), false);
  assert.equal(canShare(true, false, false), true);
});
