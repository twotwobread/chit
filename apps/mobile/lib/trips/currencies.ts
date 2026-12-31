import type { SupportedCurrency } from '@i-um/api-contract';

export const currencyNames = {
  KRW: '원',
  JPY: '엔',
  USD: '달러',
  EUR: '유로',
  THB: '태국 바트',
  TWD: '대만 달러',
  VND: '베트남 동',
  PHP: '필리핀 페소',
  SGD: '싱가포르 달러',
  HKD: '홍콩 달러',
  CNY: '중국 위안',
  GBP: '영국 파운드',
  AUD: '호주 달러',
  CAD: '캐나다 달러',
} satisfies Record<SupportedCurrency, string>;

export const supportedCurrencies = Object.keys(currencyNames) as SupportedCurrency[];

export function isSupportedCurrency(currency: string): currency is SupportedCurrency {
  return Object.prototype.hasOwnProperty.call(currencyNames, currency);
}

export function isZeroDecimalCurrency(currency: string): boolean {
  return currency === 'KRW' || currency === 'JPY' || currency === 'VND';
}

export function currencyOptionLabel(currency: SupportedCurrency): string {
  return `${currency} ${currencyNames[currency]}`;
}

export function formatMoney(minor: number, currency: SupportedCurrency): string {
  if (isZeroDecimalCurrency(currency)) {
    const unit = currency === 'VND' ? '동' : currencyNames[currency];
    return `${minor.toLocaleString('ko-KR')}${unit}`;
  }
  const magnitude = Math.abs(minor);
  const whole = Math.floor(magnitude / 100).toLocaleString('ko-KR');
  const fraction = String(magnitude % 100).padStart(2, '0');
  const prefix = currency === 'USD' ? '$' : currency === 'EUR' ? '€' : `${currency} `;
  return `${prefix}${minor < 0 ? '-' : ''}${whole}.${fraction}`;
}
