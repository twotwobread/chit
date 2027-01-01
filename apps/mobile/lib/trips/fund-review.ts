import type { DayExpenseListItem, WalletBalance } from '@i-um/api-contract';

export type FundSnapshot = Omit<WalletBalance, 'personalMinor'>;
const labels = { deposit: '공금 입금', transfer: '개인 지갑에서 이체', adjust: '잔액 조정' };

export function fundReview(balance: FundSnapshot, expenses: readonly DayExpenseListItem[]) {
  const rows = (balance.fundEntries ?? []).map((entry) => ({
    when: entry.recordedAt ? '기록 ' + entry.recordedAt : '기록 시각 없음',
    label: labels[entry.kind],
    minor: entry.amountMinor,
    expense: false,
    order: entry.recordedAt ? Date.parse(entry.recordedAt) : Infinity,
  }));
  for (const e of expenses.filter((e) => e.currency === balance.currency && e.walletSource === 'fund')) {
    rows.push({
      when: '결제일 ' + e.expenseDate + (e.createdAt ? ' · 기록 ' + e.createdAt : ''),
      label: e.displayTitle,
      minor: -e.amountMinor,
      expense: true,
      order: e.createdAt ? Date.parse(e.createdAt) : Infinity,
    });
  }
  rows.sort((a, b) => a.order - b.order);
  const net = rows.reduce((sum, row) => sum + BigInt(row.minor), 0n);
  return { rows, difference: balance.fundEntries ? Number(net - BigInt(balance.fundMinor)) : undefined };
}
