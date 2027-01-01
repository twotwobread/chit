import { formatMoney, isSupportedCurrency } from './currencies';

export function ledgerMoney(minor: number, currency: string): string {
  return isSupportedCurrency(currency) ? formatMoney(minor, currency) : `${minor} (${currency} 최소 단위)`;
}
