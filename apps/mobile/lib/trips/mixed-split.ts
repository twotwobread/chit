export type MixedSplitPerson = { participantId: string; personalMinor: number };
export type MixedSplitAllocation = { participantId: string; amountMinor: number };

function isSafeNonNegativeInteger(value: number): boolean {
  return Number.isSafeInteger(value) && value >= 0;
}

/**
 * Allocates `totalMinor` (target currency) across people for a source-currency
 * expense of `sourceMinor`. Each person owes their personal items plus an equal
 * share of the remaining source amount; that source share is converted to the
 * target currency proportionally in a single step (no intermediate rounding),
 * using exact BigInt largest-remainder apportionment with ties broken by
 * participantId ascending. Results are returned in input order.
 *
 * Returns null for invalid input (empty/duplicate ids, non-integer, negative,
 * unsafe numbers, zero source, or personal items exceeding the source amount).
 */
export function allocateMixedSplit(
  totalMinor: number,
  sourceMinor: number,
  people: MixedSplitPerson[],
): MixedSplitAllocation[] | null {
  if (!isSafeNonNegativeInteger(totalMinor)) return null;
  if (!isSafeNonNegativeInteger(sourceMinor) || sourceMinor === 0) return null;
  if (!Array.isArray(people) || people.length === 0) return null;

  const seen = new Set<string>();
  let personalSum = 0n;
  for (const person of people) {
    if (!person || typeof person.participantId !== 'string' || person.participantId === '') return null;
    if (seen.has(person.participantId)) return null;
    seen.add(person.participantId);
    if (!isSafeNonNegativeInteger(person.personalMinor)) return null;
    personalSum += BigInt(person.personalMinor);
  }

  const source = BigInt(sourceMinor);
  if (personalSum > source) return null;

  const count = BigInt(people.length);
  const remaining = source - personalSum;
  const total = BigInt(totalMinor);
  // share_i = personal_i + remaining / n  =>  weight_i = personal_i * n + remaining, sum = source * n
  const denominator = source * count;

  const rows = people.map((person) => {
    const numerator = total * (BigInt(person.personalMinor) * count + remaining);
    return {
      participantId: person.participantId,
      amount: numerator / denominator,
      remainder: numerator % denominator,
    };
  });

  let leftover = total - rows.reduce((acc, row) => acc + row.amount, 0n);
  const order = [...rows].sort((a, b) => {
    if (a.remainder !== b.remainder) return a.remainder > b.remainder ? -1 : 1;
    return a.participantId < b.participantId ? -1 : a.participantId > b.participantId ? 1 : 0;
  });
  for (const row of order) {
    if (leftover <= 0n) break;
    row.amount += 1n;
    leftover -= 1n;
  }

  return rows.map((row) => ({ participantId: row.participantId, amountMinor: Number(row.amount) }));
}
