import { isZeroDecimalCurrency } from './currencies';
import type { CreateTripExpenseRequest, PaymentMethod, SupportedCurrency } from '@i-um/api-contract';
import { isValidDate } from './date';
import { parseAmountMinor } from './quick-expense';

export type WalletKind = 'regular' | 'public_fund';
export type WalletReceipt = { id: string; name: string; tripPlaceId: string | null };

export function buildWalletCapture(input: {
  kind: WalletKind;
  receipt?: WalletReceipt | null;
  paymentMethod?: PaymentMethod;
  requestId?: string;
  amount: string;
  currency: SupportedCurrency;
  date: string;
  dayId: string;
  itemId: string | null;
  payer: string | null;
  participants: string[];
}): { ok: false; message: string } | { ok: true; request: CreateTripExpenseRequest } {
  if ((isZeroDecimalCurrency(input.currency)) && input.amount.includes('.'))
    return { ok: false, message: `${input.currency}는 소수 단위 없이 입력해주세요.` };
  const parsed = parseAmountMinor(input.amount, input.currency);
  if (!parsed.ok) return parsed;
  if (!input.payer || !input.participants.includes(input.payer))
    return { ok: false, message: '여행 참여자 정보를 확인해주세요.' };
  if (!isValidDate(input.date)) return { ok: false, message: '결제일을 연-월-일 형식으로 확인해주세요.' };
  const itemId = input.receipt ? null : input.itemId;
  const cash = input.paymentMethod === 'cash';
  if (cash && !input.requestId?.trim()) return { ok: false, message: '지갑을 다시 열어주세요.' };
  return {
    ok: true,
    request: {
      ...(input.paymentMethod && { paymentMethod: input.paymentMethod }),
      ...(input.requestId && { requestId: input.requestId }),
      ...(cash && { walletSource: input.kind === 'public_fund' ? 'fund' : 'personal' }),
      ...(input.receipt && { receiptDraftId: input.receipt.id }),
      title: itemId ? null : input.receipt?.name.trim() || (cash ? '현금 지출' : '지출'),
      expenseDate: input.date,
      tripDayId: input.dayId,
      scheduleItemId: itemId,
      tripPlaceId: input.receipt?.tripPlaceId ?? null,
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
