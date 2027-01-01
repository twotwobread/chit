import type { ExpensePaymentPart, SupportedCurrency } from '@i-um/api-contract';
import { formatAmountInput, parseAmountMinor } from './quick-expense';

export type PaymentDraft = Omit<ExpensePaymentPart, 'amountMinor'> & { amountInput: string };

export function restorePayments(parts: ExpensePaymentPart[] | undefined, currency: SupportedCurrency): PaymentDraft[] {
  return (parts ?? []).map(({ amountMinor, ...part }) => ({
    ...part,
    amountInput: formatAmountInput(amountMinor, currency),
  }));
}

export function parsePayments(
  rows: PaymentDraft[],
  currency: SupportedCurrency,
  total: number,
): ExpensePaymentPart[] | undefined {
  if (!rows.length) return undefined;
  let remaining = total;
  const parts = rows.map(({ amountInput, participantId, walletSource, paymentMethod }) => {
    const part = { participantId, walletSource, paymentMethod };
    const parsed = parseAmountMinor(amountInput, currency);
    if (
      !parsed.ok ||
      !part.participantId ||
      parsed.amountMinor > remaining ||
      part.walletSource === 'fund' ||
      (part.walletSource && part.paymentMethod !== 'cash')
    )
      throw new Error('invalid payment part');
    remaining -= parsed.amountMinor;
    return { ...part, amountMinor: parsed.amountMinor };
  });
  if (rows.length < 2 || rows.length > 64 || remaining !== 0) throw new Error('payment total mismatch');
  return parts;
}

export function expensePayerName(expense: { payments?: ExpensePaymentPart[]; payer: { displayName: string } }) {
  if (!expense.payments?.length) return expense.payer.displayName.trim() || '참여자';
  return [...new Map(expense.payments.map((p) => [p.participantId, p.displayName?.trim() || '참여자'])).values()].join(
    ' · ',
  );
}
