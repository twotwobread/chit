import { lodgingOccupants, lodgingPreview, type Lodging } from './lodging';
import type { SupportedCurrency } from '@i-um/api-contract';
import { isSupportedCurrency } from './currencies';
import { buildMixedPreview, parseAmountMinor, formatAmountInput } from './quick-expense';
import { buildItemSharesPreview, type ItemShareRow } from './item-shares';

export const reasons = { charge: '실제 청구액', pool: '환전 원가 가중평균', rate: '여행 기준 환율' };
export type Calculation = {
  lodging?: Lodging;
  fx?: { currency: SupportedCurrency; amount: string; won: string; basis: keyof typeof reasons };
  mixed?: {
    sourceCurrency: SupportedCurrency;
    sourceInput: string;
    adjusted: boolean;
    people: { participantId: string; amountInput: string }[];
    items: ItemShareRow[];
  };
};
export type CalculationProps = { calculation?: Calculation; onCalculation?: (next: Calculation | undefined) => void };
type Target = {
  currency?: SupportedCurrency;
  amountMinor: number;
  splits?: { participantId?: string; participant?: { participantId: string | null }; amountMinor: number }[];
};
function verified(value: Calculation, target: Target) {
  const { currency, amountMinor, splits } = target;
  if (!currency) return;
  const result: Calculation = {};
  const { fx, mixed } = value;
  if (
    fx &&
    currency === 'KRW' &&
    fx.won === String(amountMinor) &&
    fx.currency !== 'KRW' &&
    typeof fx.currency === 'string' &&
    typeof fx.basis === 'string' &&
    isSupportedCurrency(fx.currency) &&
    Object.hasOwn(reasons, fx.basis) &&
    typeof fx.amount === 'string' &&
    parseAmountMinor(fx.amount, fx.currency).ok
  )
    result.fx = fx;
  if (
    mixed &&
    splits?.length &&
    typeof mixed.sourceCurrency === 'string' &&
    isSupportedCurrency(mixed.sourceCurrency) &&
    typeof mixed.sourceInput === 'string' &&
    typeof mixed.adjusted === 'boolean' &&
    Array.isArray(mixed.people) &&
    mixed.people.every((p) => typeof p.participantId === 'string' && typeof p.amountInput === 'string')
  ) {
    const preview = buildMixedPreview({ ...mixed, currency, amountInput: formatAmountInput(amountMinor, currency) });
    // A zero burden is omitted from persisted manual splits. Keep its item
    // quantities when every positive allocation still matches the saved expense.
    const rows = preview.rows?.filter((row) => row.amountMinor > 0);
    const positiveSplits = splits.filter((split) => split.amountMinor > 0);
    if (
      rows &&
      rows.length === positiveSplits.length &&
      rows.every((row) =>
        positiveSplits.some(
          (s) =>
            (s.participantId ?? s.participant?.participantId) === row.participantId &&
            s.amountMinor === row.amountMinor,
        ),
      )
    ) {
      const participants = mixed.people.map((p) => ({ ...p, displayName: '' }));
      const items =
        Array.isArray(mixed.items) &&
        mixed.items.every(
          (row) =>
            row &&
            typeof row.name === 'string' &&
            typeof row.priceInput === 'string' &&
            row.quantities &&
            typeof row.quantities === 'object' &&
            !Array.isArray(row.quantities) &&
            Object.values(row.quantities).every((q) => typeof q === 'string'),
        )
          ? mixed.items
          : [];
      const detail = buildItemSharesPreview({
        currency: mixed.sourceCurrency,
        sourceInput: mixed.sourceInput,
        participants,
        rows: items,
      });
      result.mixed = {
        ...mixed,
        items:
          detail.ok && mixed.people.every((p) => (detail.amounts[p.participantId] || '0') === (p.amountInput || '0'))
            ? items
            : [],
      };
    }
  }
  if (value.lodging && splits?.length) {
    const participants = lodgingOccupants(value.lodging);
    const preview = lodgingPreview(value.lodging, currency, formatAmountInput(amountMinor, currency), participants);
    const expected = new Map(splits.map((s) => [s.participantId ?? s.participant?.participantId, s.amountMinor]));
    if (
      preview.ok &&
      expected.size === splits.length &&
      [...expected].every(([id, minor]) => !!id && preview.totals.get(id) === minor) &&
      [...preview.totals].every(([id, minor]) => (expected.get(id) ?? 0) === minor)
    )
      result.lodging = value.lodging;
  }
  return result.lodging || result.fx || result.mixed ? result : undefined;
}
export function unpackCalculation(raw: string | null | undefined, target: Target) {
  if (!raw || raw.length > 24000) return;
  try {
    const value = JSON.parse(raw);
    if (value.version === 1) return verified(value, target);
  } catch {
    return;
  }
}
export function packCalculation(value: Calculation | undefined, target: Target) {
  if (!value) return;
  const valid = verified(value, target);
  if (!valid) return;
  const raw = JSON.stringify({ version: 1, ...valid });
  if (raw.length > 24000) throw new Error('calculation too large');
  return raw;
}
