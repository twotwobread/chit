import type { CreateTripExpenseRequest, SupportedCurrency } from '@i-um/api-contract';
import { parseAmountMinor } from './quick-expense';

export type WalletKind = 'regular' | 'public_fund';
export function buildWalletCapture(input: {
  kind: WalletKind;
  amount: string;
  currency: SupportedCurrency;
  date: string;
  dayId: string;
  itemId: string | null;
  payer: string | null;
  participants: string[];
}): { ok: false; message: string } | { ok: true; request: CreateTripExpenseRequest } {
  if ((input.currency === 'KRW' || input.currency === 'JPY') && input.amount.includes('.'))
    return { ok: false, message: `${input.currency}는 소수 단위 없이 입력해주세요.` };
  const parsed = parseAmountMinor(input.amount, input.currency);
  if (!parsed.ok) return parsed;
  if (!input.payer || !input.participants.includes(input.payer))
    return { ok: false, message: '여행 참여자 정보를 확인해주세요.' };
  return {
    ok: true,
    request: {
      title: input.itemId ? null : '현금 지출',
      expenseDate: input.date,
      tripDayId: input.dayId,
      scheduleItemId: input.itemId,
      tripPlaceId: null,
      amountMinor: parsed.amountMinor,
      currency: input.currency,
      expenseKind: input.kind,
      expenseCategory: 'etc',
      payerParticipantId: input.payer,
      participantIds: input.kind === 'public_fund' ? input.participants : [input.payer],
      splitPolicy: 'equal',
      memo: null,
      includeInSettlement: false,
    },
  };
}
