import type { ExpenseDashboardTotalSectionViewModel } from './expense-dashboard';
import { formatMoney } from './quick-expense';

// Approved v3 ledger (mock 02) wording built from the existing per-currency dashboard totals.

export type LedgerBreakdownRowViewModel = {
  key: 'included' | 'excluded';
  label: string;
  countLabel: string;
  amountLabel: string;
  ratio: number;
};

export function ledgerExcludedCountLabel(section: ExpenseDashboardTotalSectionViewModel): string {
  return section.excludedExpenseCount > 0 ? `제외 ${section.excludedExpenseCount}건` : '제외 없음';
}

/** 지출 비중 rows: same-currency totals split by settlement inclusion, zero rows omitted. */
export function buildLedgerBreakdownRows(
  section: ExpenseDashboardTotalSectionViewModel,
): LedgerBreakdownRowViewModel[] {
  const excludedMinor = section.totalMinor - section.includedMinor;
  const includedCount = section.expenseCount - section.excludedExpenseCount;
  const rows: LedgerBreakdownRowViewModel[] = [];
  if (includedCount > 0) {
    rows.push({
      key: 'included',
      label: '정산 포함',
      countLabel: `${includedCount}건`,
      amountLabel: formatMoney(section.includedMinor, section.currency),
      ratio: section.totalMinor > 0 ? section.includedMinor / section.totalMinor : 0,
    });
  }
  if (section.excludedExpenseCount > 0) {
    rows.push({
      key: 'excluded',
      label: '정산 제외',
      countLabel: `${section.excludedExpenseCount}건`,
      amountLabel: formatMoney(excludedMinor, section.currency),
      ratio: section.totalMinor > 0 ? excludedMinor / section.totalMinor : 0,
    });
  }
  return rows;
}

export function ledgerRowSubtitle(row: {
  dateLabel: string;
  settlementLabel: string | null;
  payerLabel: string;
}): string {
  return `${row.dateLabel}  ·  ${row.settlementLabel ? '정산 제외' : row.payerLabel}`;
}
