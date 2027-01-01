import type { Expense, ExpenseSubmission, UpdateExpenseRequest } from '@i-um/api-contract';
import { packCalculation, unpackCalculation } from './calculation';
import { buildItemSharesPreview } from './item-shares';
import { buildMixedPreview, formatAmountInput } from './quick-expense';

// Only quantities explicitly named in the reply change. Unmatched rows need author review.
export function previewSubmission(expense: Expense, reply: ExpenseSubmission) {
  const calculation = unpackCalculation(expense.calculation, expense);
  const amountInput = formatAmountInput(expense.amountMinor, expense.currency);
  const people = expense.splits.flatMap((s) =>
    s.participant.participantId ? [{ participantId: s.participant.participantId, amountInput: '' }] : [],
  );
  const mixed =
    calculation?.mixed ??
    (expense.splitPolicy === 'equal' && people.length === expense.splits.length
      ? {
          people,
          sourceCurrency: expense.currency,
          sourceInput: amountInput,
          adjusted: false,
          items: [
            {
              key: 'expense',
              name: expense.displayTitle,
              priceInput: amountInput,
              quantities: Object.fromEntries(people.map((p) => [p.participantId, '1'])),
            },
          ],
        }
      : undefined);
  if (!mixed || !reply.items.length || !mixed.people.some((p) => p.participantId === reply.participantId)) return;
  const counts = new Map(reply.items.map((i) => [i.name.trim(), i.quantity]));
  if (reply.items.some((i) => mixed.items.filter((row) => row.name.trim() === i.name.trim()).length !== 1)) return;
  const items = mixed.items.map((row) => {
    const count = counts.get(row.name.trim());
    return count === undefined
      ? row
      : { ...row, quantities: { ...row.quantities, [reply.participantId]: String(count) } };
  });
  const detail = buildItemSharesPreview({
    currency: mixed.sourceCurrency,
    sourceInput: mixed.sourceInput,
    participants: mixed.people.map((p) => ({ ...p, displayName: '' })),
    rows: items,
  });
  if (!detail.ok) return;
  const updated = {
    ...mixed,
    items,
    people: mixed.people.map((p) => ({ ...p, amountInput: detail.amounts[p.participantId] })),
  };
  const amounts = buildMixedPreview({ ...updated, currency: expense.currency, amountInput });
  if (!amounts.rows) return;
  return { calculation: { ...calculation, mixed: updated }, rows: amounts.rows };
}

// Build the approval from the reviewed expense snapshot. Unrelated draft edits
// in the general editor never become part of a one-tap approval.
export function buildSubmissionApproval(
  expense: Expense,
  reply: ExpenseSubmission,
  preview: NonNullable<ReturnType<typeof previewSubmission>>,
): UpdateExpenseRequest {
  const payerParticipantId = expense.payer.participantId;
  if (!expense.canEditCalculation || !payerParticipantId || reply.status !== 'pending')
    throw new Error('이 답장을 승인할 수 없어요.');
  const splits = preview.rows
    .filter((row) => row.amountMinor > 0)
    .map(({ participantId, amountMinor }) => ({ participantId, amountMinor }));
  const calculation = packCalculation(preview.calculation, {
    currency: expense.currency,
    amountMinor: expense.amountMinor,
    splits,
  });
  if (!calculation) throw new Error('계산 근거를 확인할 수 없어요. 편집기에서 부담액을 검토해 주세요.');
  return {
    approveSubmissionId: reply.id,
    amountMinor: expense.amountMinor,
    payerParticipantId,
    splitPolicy: 'manual',
    splits,
    calculation,
    title: expense.title,
    memo: expense.memo,
    scheduleItemId: expense.scheduleItemId,
    tripPlaceId: expense.scheduleItemId ? null : (expense.place?.tripPlaceId ?? null),
  };
}
