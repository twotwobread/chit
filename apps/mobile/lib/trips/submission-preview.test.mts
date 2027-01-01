import test from 'node:test';
import assert from 'node:assert/strict';
import type { Expense, ExpenseSubmission } from '@i-um/api-contract';
import { buildSubmissionApproval, previewSubmission } from './submission-preview';
import { packCalculation, unpackCalculation } from './calculation';

const expense = {
  currency: 'KRW',
  amountMinor: 12000,
  displayTitle: '차',
  splitPolicy: 'equal',
  splits: ['a', 'b'].map((participantId) => ({ participant: { participantId }, amountMinor: 6000 })),
} as Expense;
const reply: ExpenseSubmission = {
  id: 'test',
  participantId: 'b',
  version: 1,
  status: 'pending',
  hasEvidence: false,
  items: [{ name: '차', quantity: 0 }],
  reason: '마시지 않았어요',
};
test('0개 답장을 불러오면 편집기에서만 12,000원과 0원을 제안한다', () => {
  const result = previewSubmission(expense, reply);
  assert.ok(result);
  assert.deepEqual(
    result.rows.map((r) => r.amountMinor),
    [12000, 0],
  );
  assert.deepEqual(
    expense.splits.map((s) => s.amountMinor),
    [6000, 6000],
  );
  const saved = { ...expense, splits: [{ participantId: 'a', amountMinor: 12000 }] };
  const calc = packCalculation(result.calculation, saved);
  assert.deepEqual(unpackCalculation(calc, saved)?.mixed?.items[0].quantities, { a: '1', b: '0' });
  assert.equal(unpackCalculation(calc, expense), undefined);
});
test('이름이나 사람을 확인할 수 없는 제안은 금액을 추정하지 않는다', () => {
  assert.equal(previewSubmission(expense, { ...reply, items: [{ name: '물', quantity: 0 }] }), undefined);
  assert.equal(previewSubmission(expense, { ...reply, participantId: 'c' }), undefined);
  assert.equal(previewSubmission(expense, { ...reply, items: [] }), undefined);
});

test('작성자가 확인한 부담액을 한 번의 지출 저장 요청에 담는다', () => {
  const savedExpense = {
    ...expense,
    canEditCalculation: true,
    payer: { participantId: 'a', displayName: 'A', source: 'live' as const },
    memo: '원래 메모',
    title: '차',
    scheduleItemId: null,
    place: null,
  };
  const preview = previewSubmission(savedExpense, reply);
  assert.ok(preview);
  const request = buildSubmissionApproval(savedExpense, reply, preview);
  assert.deepEqual(request.splits, [{ participantId: 'a', amountMinor: 12000 }]);
  assert.equal(request.approveSubmissionId, reply.id);
  assert.equal(request.amountMinor, 12000);
  assert.equal(request.payerParticipantId, 'a');
  assert.equal(request.memo, '원래 메모');
  assert.equal(request.payments, undefined);
  assert.deepEqual(
    unpackCalculation(request.calculation, { ...savedExpense, splits: request.splits })?.mixed?.items[0].quantities,
    { a: '1', b: '0' },
  );
  assert.throws(() => buildSubmissionApproval({ ...savedExpense, canEditCalculation: false }, reply, preview));
});
