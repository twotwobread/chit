import type { PaymentMethod } from '@i-um/api-contract';

export const paymentMethodLabels = { cash: '현금', card: '카드', pay: '페이' } satisfies Record<PaymentMethod, string>;

export function isPaymentMethod(value: unknown): value is PaymentMethod {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(paymentMethodLabels, value);
}
