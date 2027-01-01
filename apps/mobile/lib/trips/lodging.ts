import type { SupportedCurrency } from '@i-um/api-contract';
import { buildItemSharesPreview, type ItemShareParticipant } from './item-shares';
import { formatAmountInput, parseAmountMinor } from './quick-expense';

export type Night = { priceInput: string; participantIds: string[] };
export type Lodging = { checkIn: string; checkOut: string; nights: Night[] };

function utcDay(date: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return NaN;
  const time = Date.parse(date + 'T00:00:00Z');
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === date ? time : NaN;
}

export function lodgingDates(start: string, end: string) {
  const first = utcDay(start);
  const count = (utcDay(end) - first) / 86400000;
  // Each stored night needs at least 32 characters in the 24,000-character evidence field.
  if (!Number.isInteger(count) || count < 1 || count > 750) return [];
  return Array.from({ length: count }, (_, i) => new Date(first + i * 86400000).toISOString().slice(0, 10));
}

export function lodgingPreview(
  stay: Lodging,
  currency: SupportedCurrency,
  amountInput: string,
  participants: ItemShareParticipant[],
) {
  const dates = lodgingDates(stay.checkIn, stay.checkOut);
  const fail = (error: string) => ({ ok: false as const, error });
  if (!dates.length || dates.length !== stay.nights.length) return fail('체크인과 체크아웃 날짜를 확인해 주세요.');
  const paid = parseAmountMinor(amountInput, currency);
  if (!paid.ok) return fail('실결제액을 입력해 주세요.');
  const ids = new Set(participants.map((p) => p.participantId));
  const totals = new Map(participants.map((p) => [p.participantId, 0]));
  const lines = [];
  let sum = 0n;
  for (const [i, night] of stay.nights.entries()) {
    const date = dates[i];
    if (
      !night.participantIds.length ||
      new Set(night.participantIds).size !== night.participantIds.length ||
      night.participantIds.some((id) => !ids.has(id))
    )
      return fail(date + ' 부담자를 선택해 주세요.');
    const quantities = Object.fromEntries(night.participantIds.map((id) => [id, '1']));
    const preview = buildItemSharesPreview({
      currency,
      participants,
      sourceInput: night.priceInput,
      rows: [{ key: date, name: date, priceInput: night.priceInput, quantities }],
    });
    if (!preview.ok) return fail(date + ' 요금을 확인해 주세요.');
    sum += BigInt(preview.itemizedMinor);
    for (const p of preview.totals) totals.set(p.participantId, totals.get(p.participantId)! + p.amountMinor);
    lines.push({ date, shares: preview.totals.filter((p) => night.participantIds.includes(p.participantId)) });
  }
  const difference = BigInt(paid.amountMinor) - sum;
  if (difference !== 0n) {
    const magnitude = difference > 0n ? difference : -difference;
    const label =
      magnitude <= BigInt(Number.MAX_SAFE_INTEGER)
        ? formatAmountInput(Number(magnitude), currency) + ' ' + currency
        : magnitude + ' 최소 통화 단위';
    return fail('밤별 합계가 실결제액보다 ' + label + (difference > 0n ? ' 부족해요.' : ' 많아요.'));
  }
  return { ok: true as const, totals, lines };
}

// A manual split omits zero amounts. An occupant can still owe zero after rounding.
export function lodgingOccupants(stay: Lodging) {
  return [...new Set(stay.nights.flatMap((night) => night.participantIds))].map((participantId) => ({
    participantId,
    displayName: '',
  }));
}
