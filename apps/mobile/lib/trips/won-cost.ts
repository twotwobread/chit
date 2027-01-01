import type { SupportedCurrency } from '@i-um/api-contract';
import { isZeroDecimalCurrency } from './currencies';
import { parseAmountMinor } from './quick-expense';

export const pools = ['cash', 'fund', 'card'] as const;
type Pool = (typeof pools)[number];
type Exchange = { foreign: string; won: string };
export type Rates = Record<Pool, Exchange[]> & { rate: string };
export const emptyRates: Rates = { cash: [], fund: [], card: [], rate: '' };
export function rateKey(user: string, trip: string, currency: SupportedCurrency) {
  const encode = (s: string) => Array.from(s, (c) => c.codePointAt(0)!.toString(16)).join('-');
  return `chit.fx.1.${encode(user)}.${encode(trip)}.${currency}`;
}
function amount(s: string, c: SupportedCurrency) {
  if (typeof s !== 'string' || !/^([0-9]+|[0-9]{1,3}(,[0-9]{3})+)(\.[0-9]{1,2})?$/.test(s.trim())) return null;
  const parsed = parseAmountMinor(s, c);
  return parsed.ok ? BigInt(parsed.amountMinor) : null;
}
function fixedRate(s: string) {
  if (typeof s !== 'string' || !/^\d{1,9}(\.\d{1,6})?$/.test(s)) return null;
  const [whole, frac = ''] = s.split('.');
  return BigInt(whole + frac.padEnd(6, '0'));
}
function poolTotal(rows: Exchange[], c: SupportedCurrency) {
  let cost = 0n,
    units = 0n;
  for (const row of rows) {
    const f = amount(row?.foreign, c),
      w = amount(row?.won, 'KRW');
    if (!f || !w) return null;
    cost += w;
    units += f;
  }
  return { cost, units };
}
export function readRates(raw: string | null, c: SupportedCurrency): Rates {
  if (raw === null) return emptyRates;
  const value = JSON.parse(raw);
  if (
    !value ||
    (value.rate !== '' && !fixedRate(value.rate)) ||
    !pools.every((p) => Array.isArray(value[p]) && poolTotal(value[p], c))
  )
    throw new Error('Invalid exchange data');
  return value;
}
export function quoteWon(c: SupportedCurrency, input: string, pool: Pool, plan: Rates, charge: string) {
  const foreign = amount(input, c);
  if (!foreign || c === 'KRW') return null;
  if (charge !== '') {
    const actual = amount(charge, 'KRW');
    return actual ? { won: Number(actual), basis: 'charge' as const } : null;
  }
  const totals = poolTotal(plan[pool], c);
  if (!totals) return null;
  const numerator = totals.cost || fixedRate(plan.rate);
  if (!numerator) return null;
  const denominator = totals.units || (isZeroDecimalCurrency(c) ? 1000000n : 100000000n);
  const won = Number((foreign * numerator + denominator / 2n) / denominator);
  return Number.isSafeInteger(won) && won > 0
    ? { won, basis: totals.units ? ('pool' as const) : ('rate' as const) }
    : null;
}
