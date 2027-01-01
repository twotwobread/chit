import type { DayExpenseListItem, SupportedCurrency } from '@i-um/api-contract';

type PlaceMemory = {
  key: string;
  name: string;
  address: string | null;
  expenses: DayExpenseListItem[];
  totals: Map<SupportedCurrency, number>;
};

export function groupPlaceMemories(expenses: DayExpenseListItem[]) {
  const grouped = new Map<string, PlaceMemory>();
  const seen = new Set<string>();
  for (const expense of expenses) {
    if (seen.has(expense.id) || !expense.place) continue;
    seen.add(expense.id);
    const { tripPlaceId, name, address } = expense.place;
    const key = tripPlaceId
      ? 'place:' + tripPlaceId
      : expense.scheduleItemId
        ? 'stop:' + expense.scheduleItemId
        : 'expense:' + expense.id;
    const group: PlaceMemory = grouped.get(key) ?? { key, name, address, expenses: [], totals: new Map() };
    group.expenses.push(expense);
    group.totals.set(expense.currency, (group.totals.get(expense.currency) ?? 0) + expense.amountMinor);
    grouped.set(key, group);
  }
  return [...grouped.values()];
}

export function loadMemoryDetail<T>(
  tripId: string,
  expense: Pick<DayExpenseListItem, 'id' | 'tripDayId'>,
  api: {
    getDayExpense: (tripId: string, dayId: string, id: string) => T;
    getTripExpense: (tripId: string, id: string) => T;
  },
) {
  return expense.tripDayId
    ? api.getDayExpense(tripId, expense.tripDayId, expense.id)
    : api.getTripExpense(tripId, expense.id);
}
