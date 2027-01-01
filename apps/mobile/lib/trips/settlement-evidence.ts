import { expensePayerName } from './expense-payments';
import type { DayExpenseListItem } from '@i-um/api-contract';

import { formatMoney } from './quick-expense';

export function buildExpenseEvidence(expense: DayExpenseListItem) {
  return {
    id: expense.id,
    title: expense.displayTitle.trim() || expense.place?.name.trim() || '지출',
    amountLabel: formatMoney(expense.amountMinor, expense.currency),
    payerId: expense.payer.participantId,
    payerName: expensePayerName(expense),
    ...(expense.payments && { paymentIds: expense.payments.map((p) => p.participantId) }),
    shareRows: [...expense.splits]
      .sort((a, b) => a.splitOrder - b.splitOrder)
      .map((split) => ({
        participantId: split.participant.participantId,
        displayName: split.participant.displayName.trim() || '참여자',
        amountMinor: split.amountMinor,
        amountLabel: formatMoney(split.amountMinor, expense.currency),
      })),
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
