import type { DayExpenseListItem, ListTripExpensesResponse, SupportedCurrency, TripDay } from '@i-um/api-contract';
import { getExpenseCategoryMarkerMeta } from '../trip-ui/expense-category-markers';
import { recordedExpenseDate } from './date';
import { isPersonalExpense } from './settlement-evidence';

export type ReportEntry = { expense: DayExpenseListItem; date: string | null; day: string };
export type Breakdown = 'method' | 'kind' | 'category';
export type Period = 'day' | 'week' | 'month';

export function reportEntries(response: ListTripExpensesResponse, days: TripDay[]): ReportEntry[] {
  const labels = new Map(days.map((day) => [day.id, `Day ${day.dayOrder} · ${day.date}`]));
  function entry(expense: DayExpenseListItem, day: string) {
    return {
      expense,
      date: recordedExpenseDate(expense.expenseDate),
      day,
    };
  }
  return [
    ...response.days.flatMap((group) =>
      group.expenses.map((expense) => entry(expense, labels.get(group.tripDayId) ?? '관련 Day 정보 없음')),
    ),
    ...response.tripExpenses.map((expense) => entry(expense, '여행 전체')),
  ];
}

export function periodLabel(date: string | null, period: Period) {
  if (!date) return '결제일 미입력';
  if (period === 'day') return date;
  if (period === 'month') return date.slice(0, 7);
  const monday = new Date(date + 'T00:00:00Z');
  monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
  const start = monday.toISOString().slice(0, 10);
  monday.setUTCDate(monday.getUTCDate() + 6);
  return start + ' ~ ' + monday.toISOString().slice(0, 10);
}

export function groupByLabel(rows: ReportEntry[], label: (row: ReportEntry) => string) {
  const groups = new Map<string, ReportEntry[]>();
  for (const row of rows) {
    const key = label(row);
    const group = groups.get(key);
    if (group) group.push(row);
    else groups.set(key, [row]);
  }
  return groups;
}

export function groupReport(rows: ReportEntry[], dimension: Breakdown) {
  return groupByLabel(rows, ({ expense }) => {
    if (dimension === 'method')
      return expense.paymentMethod
        ? ({ cash: '현금', card: '카드', pay: '페이' }[expense.paymentMethod] ?? '기타')
        : '미입력';
    if (dimension === 'category') return getExpenseCategoryMarkerMeta(expense.expenseCategory).label;
    if (expense.expenseKind === 'public_fund') return '공금 지출';
    return isPersonalExpense(expense) ? '개인 지출' : '공동 지출';
  });
}

type CurrencySummary = {
  currency: SupportedCurrency;
  total: number;
  included: number;
  excluded: number;
  count: number;
};

export function summarize(rows: ReportEntry[]) {
  const currencies = new Map<SupportedCurrency, CurrencySummary>();
  for (const { expense } of rows) {
    const { currency, amountMinor, includeInSettlement } = expense;
    const summary = currencies.get(currency) ?? { currency, total: 0, included: 0, excluded: 0, count: 0 };
    summary.total += amountMinor;
    summary[includeInSettlement ? 'included' : 'excluded'] += amountMinor;
    summary.count++;
    currencies.set(currency, summary);
  }
  return [...currencies.values()];
}

export function entriesInPeriod(rows: ReportEntry[], start: string, end: string) {
  return rows.filter(({ date }) => date !== null && date >= start && date <= end);
}

export function breakdownGroups(rows: ReportEntry[], dimension: Breakdown) {
  const totals = new Map(summarize(rows).map((s) => [s.currency, s.total]));
  return [...groupReport(rows, dimension)].map(([label, entries]) => ({
    label,
    entries,
    summaries: summarize(entries).map((summary) => {
      const total = totals.get(summary.currency) ?? 0;
      return { ...summary, percentage: total ? Math.round((summary.total * 100) / total) : 0 };
    }),
  }));
}
