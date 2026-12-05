import { formatMoney } from './quick-expense';

export function ledgerMoney(minor: number, currency: string): string {
  switch (currency) {
    case 'KRW':
    case 'JPY':
    case 'EUR':
    case 'USD':
      return formatMoney(minor, currency);
    default:
      return `${minor} (${currency} 최소 단위)`;
  }
}
