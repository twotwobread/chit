import type { PersonalSettlementRequest } from '@i-um/api-contract';

type Transfer = Pick<PersonalSettlementRequest, 'sending' | 'status'>;

export function inboxTab(row: Transfer) {
  return row.status === 'confirmed' ? 'done' : row.sending;
}

export function transferAction(row: Transfer) {
  if (row.sending && row.status === 'pending') return 'sent';
  if (!row.sending && row.status === 'sent') return 'confirmed';
  return null;
}

export const transferLabel = {
  pending: '송금 전',
  sent: '입금 확인 대기',
  confirmed: '입금 확인 완료',
};
