import { buildCreateTripExpenseRequest, formatAmountInput } from './quick-expense';
import test from 'node:test';
import assert from 'node:assert/strict';
import { lodgingDates, lodgingPreview } from './lodging';
import { packCalculation, unpackCalculation } from './calculation';
import { buildPersonalSettlementCopyViewModel } from './personal-settlement-copy';
import type { DayExpenseListItem, GetTripSettlementResponse } from '@i-um/api-contract';

const people = ['A', 'B', 'guest-C', 'guest-D'].map((participantId) => ({ participantId, displayName: participantId }));
const stay = {
  checkIn: '2028-02-28',
  checkOut: '2028-03-01',
  nights: [
    { priceInput: '80000', participantIds: ['A', 'B'] },
    { priceInput: '120000', participantIds: people.map((p) => p.participantId) },
  ],
};
const expense = {
  currency: 'KRW' as const,
  amountMinor: 200000,
  splits: people.map((participant, i) => ({ participant, amountMinor: i < 2 ? 70000 : 30000 })),
};

test('one booking retains nightly evidence and reconciles a single advance', () => {
  const result = lodgingPreview(stay, 'KRW', '200000', people);
  assert.ok(result.ok);
  assert.deepEqual([...result.totals.values()], [70000, 70000, 30000, 30000]);
  assert.equal(expense.amountMinor - result.totals.get('A')!, 130000);
  const raw = packCalculation({ lodging: stay }, expense);
  assert.deepEqual(unpackCalculation(raw, expense)?.lodging, stay);
  assert.equal(unpackCalculation(raw, { ...expense, amountMinor: 200001 }), undefined);
  const edited = { ...stay, nights: [{ ...stay.nights[0], participantIds: ['B'] }, stay.nights[1]] };
  assert.equal(packCalculation({ lodging: edited }, expense), undefined);
  const updated = {
    ...expense,
    splits: expense.splits.map((s, i) => ({ ...s, amountMinor: i === 1 ? 110000 : 30000 })),
  };
  assert.deepEqual(unpackCalculation(packCalculation({ lodging: edited }, updated), updated)?.lodging, edited);
});
test('rejects invalid dates, empty occupants, and both directions of mismatch', () => {
  assert.deepEqual(lodgingDates('2027-02-29', '2027-03-02'), []);
  for (const total of ['199999', '200001'])
    assert.match(JSON.stringify(lodgingPreview(stay, 'KRW', total, people)), /1 KRW/);
  assert.equal(
    lodgingPreview(
      { ...stay, nights: [stay.nights[0], { ...stay.nights[1], participantIds: [] }] },
      'KRW',
      '200000',
      people,
    ).ok,
    false,
  );
});
test('each odd-cent night conserves its own minor units', () => {
  const result = lodgingPreview(
    { ...stay, nights: stay.nights.map((n) => ({ ...n, priceInput: '1.01' })) },
    'USD',
    '2.02',
    people,
  );
  assert.ok(result.ok);
  assert.deepEqual(
    result.lines.map((l) => l.shares.map((s) => s.amountMinor)),
    [
      [51, 50],
      [26, 25, 25, 25],
    ],
  );
});
test('personal opt-in text only includes own nights and charges', () => {
  const fromParticipant = people[2],
    toParticipant = people[0];
  const settlement = {
    currencySummaries: [
      {
        currency: 'KRW',
        balances: [{ participant: fromParticipant, paidMinor: 0, shareMinor: 30000, netMinor: -30000 }],
        suggestedTransfers: [{ fromParticipant, toParticipant, amountMinor: 30000 }],
      },
    ],
  } as GetTripSettlementResponse;
  const row = {
    ...expense,
    includeInSettlement: true,
    displayTitle: '예약번호-비밀주소',
    calculation: packCalculation({ lodging: stay }, expense),
  } as DayExpenseListItem;
  const own = buildPersonalSettlementCopyViewModel(settlement, '여행', [row]).participants[0];
  assert.doesNotMatch(own.message, /숙박/);
  assert.match(own.detailMessage!, /2028-02-29 숙박 부담/);
  assert.doesNotMatch(own.detailMessage!, /02-28|guest-D|예약번호|비밀주소/);
});

test('partial refund preserves original night and explains only the recipient’s reduction', () => {
  const fromParticipant = people[2],
    toParticipant = people[0];
  const settlement = {
    currencySummaries: [
      {
        currency: 'KRW',
        balances: [{ participant: fromParticipant, paidMinor: 0, shareMinor: 25000, netMinor: -25000 }],
        suggestedTransfers: [{ fromParticipant, toParticipant, amountMinor: 25000 }],
      },
    ],
  } as GetTripSettlementResponse;
  const row = {
    ...expense,
    includeInSettlement: true,
    refunds: [
      {
        operationId: 'private-code',
        refundDate: '2028-04-01',
        receiverParticipantId: 'A',
        allocations: [
          { participantId: 'guest-C', item: '비밀 주소', amountMinor: 5000 },
          { participantId: 'guest-D', item: '예약 번호', amountMinor: 10000 },
        ],
      },
    ],
    calculation: packCalculation({ lodging: stay }, expense),
  } as DayExpenseListItem;
  const [own] = buildPersonalSettlementCopyViewModel(settlement, '여행', [row]).participants;
  assert.match(own.detailMessage!, /25,000원/);
  assert.match(own.detailMessage!, /30,000원 \(원결제 기준\)/);
  assert.match(own.detailMessage!, /차감한 환불 5,000원/);
  assert.doesNotMatch(own.detailMessage!, /10,000|04-01|private-code|비밀 주소|예약 번호|guest-D/);
});
test('a zero-cent occupant survives manual split serialization', () => {
  const lodging = { ...stay, checkOut: '2028-02-29', nights: [{ priceInput: '0.01', participantIds: ['A', 'B'] }] };
  const target = { currency: 'USD' as const, amountMinor: 1, splits: [{ participantId: 'A', amountMinor: 1 }] };
  assert.deepEqual(unpackCalculation(packCalculation({ lodging }, target), target)?.lodging, lodging);
});

test('author can submit the entire booking as one unanchored trip expense', () => {
  const preview = lodgingPreview(stay, 'KRW', '200000', people);
  assert.ok(preview.ok);
  const built = buildCreateTripExpenseRequest({
    titleInput: '숙박비',
    expenseDate: '2027-01-01',
    amountInput: '200000',
    currency: 'KRW',
    selectedTripDayId: null,
    scheduleItemId: null,
    splitPolicy: 'manual',
    participantIds: people.map((p) => p.participantId),
    manualSplitInputs: [...preview.totals].map(([participantId, minor]) => ({
      participantId,
      amountInput: formatAmountInput(minor, 'KRW'),
    })),
    payerParticipantId: 'A',
    memoInput: '',
  });
  assert.ok(built.ok);
  assert.equal(built.request.amountMinor, 200000);
  assert.equal(built.request.payerParticipantId, 'A');
  assert.deepEqual(unpackCalculation(packCalculation({ lodging: stay }, built.request), built.request)?.lodging, stay);
});
