import type { SupportedCurrency, WalletBalance, WalletTransaction } from '@i-um/api-contract';
import { formatMoney, parseAmountMinor } from './quick-expense';

export const walletActionLabels = {
  personalDeposit: '내 현금 입금',
  fundDeposit: '공금 입금',
  transfer: '내 현금을 공금으로 이체',
  adjust: '공금 잔액 조정',
} as const;
export type WalletAction = keyof typeof walletActionLabels;

export function transactionActions(active: boolean, creator: boolean, closed: boolean): WalletAction[] {
  if (!active || closed) return [];
  const actions: WalletAction[] = ['personalDeposit', 'fundDeposit', 'transfer'];
  if (creator) actions.push('adjust');
  return actions;
}

export function balanceLabels(rows: readonly WalletBalance[], currency: SupportedCurrency) {
  const row = rows.find((balance) => balance.currency === currency);
  return [row?.personalMinor ?? 0, row?.fundMinor ?? 0].map((amount) =>
    amount < 0 ? `−${formatMoney(-amount, currency)} 부족` : formatMoney(amount, currency),
  );
}

export function buildTransaction(
  action: WalletAction,
  amount: string,
  currency: SupportedCurrency,
  requestId: string,
): WalletTransaction | null {
  const negative = action === 'adjust' && amount.startsWith('-');
  const magnitude = negative ? amount.slice(1) : amount;
  if (magnitude.includes(',') && !/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(magnitude)) return null;
  const parsed = parseAmountMinor(magnitude, currency);
  if (!parsed.ok) return null;
  return {
    kind: action === 'transfer' || action === 'adjust' ? action : 'deposit',
    walletSource: action === 'fundDeposit' || action === 'adjust' ? 'fund' : 'personal',
    currency,
    requestId,
    amountMinor: negative ? -parsed.amountMinor : parsed.amountMinor,
  };
}

export function walletRequestId() {
  const runtime = globalThis as typeof globalThis & { expo?: { uuidv4?: () => string } };
  return runtime.expo?.uuidv4?.() ?? globalThis.crypto.randomUUID();
}

/** Keep the exact body across ambiguous responses, even if the server committed the first write. */
export class WalletSubmission<T extends object> {
  pending: T | null = null;
  private busy = false;

  async send(body: T, write: (body: T) => Promise<unknown>, ambiguous: (error: unknown) => boolean) {
    if (this.busy) return false;
    this.busy = true;
    this.pending ??= body;
    try {
      await write(this.pending);
      this.pending = null;
      return true;
    } catch (error) {
      if (!ambiguous(error)) this.pending = null;
      throw error;
    } finally {
      this.busy = false;
    }
  }
}
