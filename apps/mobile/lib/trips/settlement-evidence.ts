import { expensePayerName } from './expense-payments';
import type { DayExpenseListItem } from '@i-um/api-contract';

import { formatMoney } from './quick-expense';

export function netExpenseAmount(expense: DayExpenseListItem) {
  return (expense.refunds ?? []).reduce(
    (net, r) => r.allocations.reduce((remaining, a) => remaining - a.amountMinor, net),
    expense.amountMinor,
  );
}

export function buildExpenseEvidence(expense: DayExpenseListItem) {
  const refundedShares = new Map<string, number>();
  for (const r of expense.refunds ?? [])
    for (const a of r.allocations)
      refundedShares.set(a.participantId, (refundedShares.get(a.participantId) ?? 0) + a.amountMinor);
  return {
    id: expense.id,
    title: expense.displayTitle.trim() || expense.place?.name.trim() || '지출',
    amountLabel: formatMoney(netExpenseAmount(expense), expense.currency),
    payerId: expense.payer.participantId,
    payerName: expensePayerName(expense),
    ...((expense.payments || expense.refunds?.length) && {
      paymentIds: [
        ...(expense.payments ?? []).map((p) => p.participantId),
        ...(expense.refunds ?? []).map((r) => r.receiverParticipantId),
      ],
    }),
    shareRows: [...expense.splits]
      .sort((a, b) => a.splitOrder - b.splitOrder)
      .map((split) => {
        const amountMinor = split.amountMinor - (refundedShares.get(split.participant.participantId ?? '') ?? 0);
        return {
          participantId: split.participant.participantId,
          displayName: split.participant.displayName.trim() || '참여자',
          amountMinor,
          amountLabel: formatMoney(amountMinor, expense.currency),
        };
      }),
  };
}

export type SettlementEvidence = ReturnType<typeof buildExpenseEvidence>;

export function selectSettlementEvidence(rows: SettlementEvidence[], participantIds: (string | null)[]) {
  const ids = new Set(participantIds.filter((id): id is string => id !== null));
  return rows.filter(
    (row) =>
      row.paymentIds?.some((id) => ids.has(id)) ||
      (row.payerId !== null && ids.has(row.payerId)) ||
      row.shareRows.some(
        (split) => split.participantId !== null && ids.has(split.participantId) && split.amountMinor > 0,
      ),
  );
}

export function excludedExpenseKind(expense: DayExpenseListItem) {
  if (expense.expenseKind === 'public_fund') return '공금 지출';
  return isPersonalExpense(expense) ? '개인 지출' : '현장 정산 완료';
}

export function isPersonalExpense(expense: DayExpenseListItem) {
  if (expense.payments && new Set(expense.payments.map((p) => p.participantId)).size > 1) return false;
  const id = expense.payer.participantId;
  return id !== null && expense.splits.length > 0 && expense.splits.every((s) => s.participant.participantId === id);
}
