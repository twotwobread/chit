import type { DayExpenseListItem, GetDayScheduleItemsResponse } from '@i-um/api-contract';
import { getScheduleItems } from './day-itinerary';
import { orderScheduleItemsByDisplayTime } from './schedule-item-ordering';
import { formatMoney, resolveTodayQuickExpenseInitialItemId } from './quick-expense';
import { groupVisitExpenses } from './trip-wallet';

export function buildTodayJourney(itinerary: GetDayScheduleItemsResponse, expenses: DayExpenseListItem[]) {
  const items = orderScheduleItemsByDisplayTime(getScheduleItems(itinerary));
  const recent = resolveTodayQuickExpenseInitialItemId(items);
  const pending = items.filter((i) => !i.arrivedAt && !i.skippedAt);
  const visits = items.map((item) => ({ id: item.id, name: item.place.name }));
  const status = new Map(
    items.map((item) => [
      item.id,
      item.arrivedAt ? '방문' : item.skippedAt ? '건너뜀' : item.id === pending[0]?.id ? '다음' : '예정',
    ]),
  );
  return {
    recent: visits.find((v) => v.id === recent)?.name,
    following: pending[1]?.place.name,
    groups: groupVisitExpenses(
      visits,
      expenses.filter((e) => e.expenseDate === itinerary.day.date),
    ).map((g) => {
      const totals = new Map<DayExpenseListItem['currency'], number>();
      for (const e of g.expenses) totals.set(e.currency, (totals.get(e.currency) ?? 0) + e.amountMinor);
      return {
        id: g.id,
        name: g.name,
        status: g.id ? status.get(g.id) : undefined,
        subtotal: [...totals].map(([currency, total]) => formatMoney(total, currency)).join(' · '),
        expenses: g.expenses.map((e) => ({
          id: e.id,
          title: e.displayTitle,
          publicFund: e.expenseKind === 'public_fund',
          amount: formatMoney(e.amountMinor, e.currency),
        })),
      };
    }),
  };
}
export type TodayJourney = ReturnType<typeof buildTodayJourney>;
