import assert from 'node:assert/strict';
import test from 'node:test';
import { buildUpdateExpenseRequest } from './expense-edit';
import { buildCreateTripExpenseRequest, buildMixedPreview, buildQuickExpenseManualSplitSummary } from './quick-expense';

const input = {
  amountInput: '165,583',
  currency: 'KRW',
  sourceCurrency: 'TWD',
  sourceInput: '3419',
  people: ['233', '824', '439', '918'].map((amountInput, i) => ({ participantId: String(i), amountInput })),
} as const;

test('receipt in TWD fills valid manual KRW amounts without rounding drift', () => {
  const result = buildMixedPreview(input);
  assert.ok(result.rows);
  assert.equal(result.sharedMinor, 100500);
  assert.deepEqual(
    result.rows.map((x) => x.amountInput),
    ['23452', '52075', '33429', '56627'],
  );
  assert.equal(buildQuickExpenseManualSplitSummary({ ...input, manualSplitInputs: result.rows }).canSubmit, true);
});
test('same currency uses charge, allows blank and zero personal amounts', () => {
  const result = buildMixedPreview({
    ...input,
    currency: 'USD',
    sourceCurrency: 'USD',
    amountInput: '12.03',
    sourceInput: '',
    people: [
      { participantId: 'a', amountInput: '' },
      { participantId: 'b', amountInput: '0.00' },
    ],
  });
  assert.deepEqual(
    result.rows?.map((x) => x.amountInput),
    ['6.02', '6.01'],
  );
});
test('invalid receipt, overage and malformed amounts cannot replace manual values', () => {
  for (const sourceInput of ['', '0', '2000', '1.001', '-12'])
    assert.equal(buildMixedPreview({ ...input, sourceInput }).rows, null);
  for (const amountInput of ['0', '', '1.2']) assert.equal(buildMixedPreview({ ...input, amountInput }).rows, null);
  assert.equal(buildMixedPreview({ ...input, people: [{ participantId: 'x', amountInput: '-2' }] }).rows, null);
});

test('create and edit send the same final shares without receipt inputs or extra fields', () => {
  const result = buildMixedPreview(input);
  assert.ok(result.rows);
  const form = {
    amountInput: input.amountInput,
    currency: input.currency,
    titleInput: '장보기',
    expenseDate: '2026-06-13',
    splitPolicy: 'manual' as const,
    participantIds: input.people.map((person) => person.participantId),
    manualSplitInputs: result.rows,
    payerParticipantId: '2',
    selectedTripDayId: null,
    scheduleItemId: null,
    memoInput: '',
  };
  const splits = [23452, 52075, 33429, 56627].map((amountMinor, i) => ({ participantId: String(i), amountMinor }));
  for (const value of [buildCreateTripExpenseRequest(form), buildUpdateExpenseRequest(form)]) {
    assert.ok(value.ok);
    assert.deepEqual(value.request.splits, splits);
    assert.equal(value.request.payerParticipantId, '2');
    assert.equal(value.request.currency, 'KRW');
    assert.equal(value.request.amountMinor, 165583);
  }
});

test('discounts, surcharges and a net partial refund scale the original same-currency shares only on request', () => {
  for (const [paid, expected] of [
    ['900', ['360', '540']],
    ['1100', ['440', '660']],
    ['500', ['200', '300']],
  ] as const) {
    const result = buildMixedPreview({
      currency: 'KRW',
      sourceCurrency: 'KRW',
      sourceInput: '1000',
      amountInput: paid,
      adjusted: true,
      people: [
        { participantId: 'a', amountInput: '400' },
        { participantId: 'b', amountInput: '600' },
      ],
    });
    assert.deepEqual(
      result.rows?.map((row) => row.amountInput),
      expected,
    );
  }
});
