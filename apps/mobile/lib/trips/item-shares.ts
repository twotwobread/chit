import { allocateMixedSplit } from './mixed-split';
import type { SupportedCurrency } from '@i-um/api-contract';

import { formatAmountInput, parseAmountMinor } from './quick-expense';

export type ItemShareParticipant = { participantId: string; displayName: string };

export type ItemShareRow = {
  key: string;
  name: string;
  priceInput: string;
  /** participantId -> integer quantity input */
  quantities: Record<string, string>;
};

export type ItemSharesPreview =
  | {
      ok: true;
      amounts: Record<string, string>;
      totals: { participantId: string; displayName: string; amountMinor: number }[];
      itemizedMinor: number;
      receiptMinor: number;
    }
  | { ok: false; error: string };

export function createItemShareRow(key: string): ItemShareRow {
  return { key, name: '', priceInput: '', quantities: {} };
}

function isBlankRow(row: ItemShareRow): boolean {
  return (
    row.name.trim() === '' &&
    row.priceInput.trim() === '' &&
    Object.values(row.quantities).every((value) => value.trim() === '')
  );
}

function parseQuantity(input: string): number | null {
  const normalized = input.trim();
  if (normalized === '') return 0;
  if (!/^\d+$/.test(normalized)) return null;
  const value = Number(normalized);
  return Number.isSafeInteger(value) ? value : null;
}

export function buildItemSharesPreview({
  currency,
  participants,
  sourceInput,
  rows,
}: {
  currency: SupportedCurrency;
  participants: ItemShareParticipant[];
  sourceInput: string;
  rows: ItemShareRow[];
}): ItemSharesPreview {
  const receipt = parseAmountMinor(sourceInput, currency);
  if (!receipt.ok) return { ok: false, error: '먼저 영수증 총액을 입력해 주세요.' };

  const filled = rows.filter((row) => !isBlankRow(row));
  if (!filled.length) return { ok: false, error: '품목을 하나 이상 입력해 주세요.' };

  const totalsMinor = participants.map(() => 0);
  let itemizedMinor = 0;
  for (const row of filled) {
    const price = parseAmountMinor(row.priceInput, currency);
    if (!price.ok) return { ok: false, error: '품목 가격을 확인해 주세요.' };
    const weights: number[] = [];
    for (const { participantId } of participants) {
      const qty = parseQuantity(row.quantities[participantId] ?? '');
      if (qty === null) return { ok: false, error: '수량은 0 이상의 정수로 입력해 주세요.' };
      weights.push(qty);
    }
    if (weights.every((w) => w === 0)) return { ok: false, error: '품목마다 산 사람의 수량을 입력해 주세요.' };
    const shares = allocateMixedSplit(
      price.amountMinor,
      weights.reduce((a, b) => a + b, 0),
      participants.map(({ participantId }, i) => ({ participantId, personalMinor: weights[i] })),
    );
    if (!shares) return { ok: false, error: '수량과 참여자를 확인해 주세요.' };
    shares.forEach((share, index) => {
      totalsMinor[index] += share.amountMinor;
    });
    itemizedMinor += price.amountMinor;
  }
  if (itemizedMinor > receipt.amountMinor) return { ok: false, error: '품목 합계가 영수증 총액보다 커요.' };

  const amounts: Record<string, string> = {};
  participants.forEach(({ participantId }, index) => {
    amounts[participantId] = formatAmountInput(totalsMinor[index], currency);
  });
  return {
    ok: true,
    amounts,
    totals: participants.map(({ participantId, displayName }, index) => ({
      participantId,
      displayName,
      amountMinor: totalsMinor[index],
    })),
    itemizedMinor,
    receiptMinor: receipt.amountMinor,
  };
}
