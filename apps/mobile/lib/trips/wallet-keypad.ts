import { isZeroDecimalCurrency, currencyNames, supportedCurrencies } from './currencies';
import type { SupportedCurrency } from '@i-um/api-contract';

import type { WalletKind } from './wallet-capture';

export const WALLET_CURRENCY_OPTIONS: readonly SupportedCurrency[] = supportedCurrencies;

export type WalletKeypadKey = '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | '00' | '.' | '0' | 'backspace';

const MAX_INTEGER_DIGITS = 12;
const MAX_FRACTION_DIGITS = 2;

export { isZeroDecimalCurrency } from './currencies';

export function walletKeypadKeys(currency: SupportedCurrency): WalletKeypadKey[] {
  return ['1', '2', '3', '4', '5', '6', '7', '8', '9', isZeroDecimalCurrency(currency) ? '00' : '.', '0', 'backspace'];
}

/** Splits keypad keys into explicit rows of three so the grid never depends on wrap math. */
export function keypadRows<T>(keys: readonly T[], columns = 3): T[][] {
  const rows: T[][] = [];
  for (let index = 0; index < keys.length; index += columns) {
    rows.push(keys.slice(index, index + columns));
  }
  return rows;
}

/** Applies one keypad press. Digits are kept as typed; nothing is converted between currencies. */
export function applyWalletKeypadKey(amount: string, key: string, currency: SupportedCurrency): string {
  if (key === 'backspace') {
    return amount.slice(0, -1);
  }
  if (key === '.') {
    if (isZeroDecimalCurrency(currency) || amount.includes('.')) {
      return amount;
    }
    return amount === '' ? '0.' : `${amount}.`;
  }
  if (!/^\d{1,2}$/.test(key)) {
    return amount;
  }

  let next = amount;
  for (const digit of key) {
    const [integer, fraction] = next.split('.');
    if (fraction !== undefined) {
      if (fraction.length >= MAX_FRACTION_DIGITS) {
        break;
      }
      next = `${next}${digit}`;
      continue;
    }
    if (integer === '' || integer === '0') {
      next = digit === '0' ? '' : digit;
      continue;
    }
    if (integer.length >= MAX_INTEGER_DIGITS) {
      break;
    }
    next = `${next}${digit}`;
  }
  return next;
}

function groupThousands(integer: string): string {
  return integer.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** Grouped digits shown on the amount line; the unit lives in the currency select beside it (mock 05). */
export function formatWalletAmountDigits(amount: string): string {
  const [integer = '', fraction] = amount.split('.');
  return `${groupThousands(integer || '0')}${fraction !== undefined ? `.${fraction}` : ''}`;
}


/** `KRW 원` style label for the currency select. */
export function walletCurrencyLabel(currency: SupportedCurrency): string {
  return `${currency} ${currency === 'USD' ? '$' : currency === 'EUR' ? '€' : currencyNames[currency]}`;
}

export function formatWalletAmountPreview(amount: string, currency: SupportedCurrency): string {
  const [integer = '', fraction] = amount.split('.');
  const body = `${groupThousands(integer || '0')}${fraction !== undefined ? `.${fraction}` : ''}`;
  if (currency === 'KRW') return `${body}원`;
  if (currency === 'JPY') return `${body}엔`;
  if (currency === 'VND') return `${body}동`;
  return `${currency === 'USD' ? '$' : currency === 'EUR' ? '€' : currency + ' '}${body}`;
}

export type WalletSourceOption = {
  kind: WalletKind;
  title: string;
  helper: string;
  tone: 'gold' | 'mint';
};

export function buildWalletSourceOptions(): WalletSourceOption[] {
  return [
    { kind: 'regular', title: '내 돈', helper: '개인 지출로만 남겨요.', tone: 'gold' },
    { kind: 'public_fund', title: '공금', helper: '함께 모은 돈에서 써요.', tone: 'mint' },
  ];
}

/**
 * Changing currency never converts the number. A fractional amount cannot move to KRW/JPY, so the previous
 * currency and amount are kept and the caller shows the message immediately; `.00`-style amounts become integers.
 */
export function resolveWalletCurrencyChange(
  amount: string,
  from: SupportedCurrency,
  to: SupportedCurrency,
): { ok: true; amount: string } | { ok: false; message: string } {
  if (!isZeroDecimalCurrency(to) || !amount.includes('.')) {
    return { ok: true, amount };
  }
  const [integer = '', fraction = ''] = amount.split('.');
  if (/^0*$/.test(fraction)) {
    return { ok: true, amount: /^0*$/.test(integer) ? '' : integer.replace(/^0+/, '') };
  }
  return {
    ok: false,
    message: `${to}는 소수 단위가 없어 ${from} 금액을 그대로 옮길 수 없어요. 소수 부분을 지우고 다시 선택해주세요.`,
  };
}
