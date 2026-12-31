export function isWalletSwipe(dx: number, dy: number): boolean {
  return dy <= -32 && -dy > Math.abs(dx) * 1.3;
}

/** A repeated stop at the same physical place is still a distinct visit. */
export function groupVisitExpenses<E extends { scheduleItemId: string | null }>(
  visits: readonly { id: string; name: string }[],
  expenses: readonly E[],
): { id: string | null; name: string; expenses: E[] }[] {
  const byId = new Map(visits.map((v) => [v.id, { ...v, expenses: [] as E[] }]));
  const other = { id: null, name: '장소 미지정', expenses: [] as E[] };
  for (const e of expenses) ((e.scheduleItemId && byId.get(e.scheduleItemId)) || other).expenses.push(e);
  return [...byId.values(), ...(other.expenses.length ? [other] : [])];
}
