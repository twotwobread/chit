import type { Expense } from '@i-um/api-contract';
import { formatMoney } from './currencies';

type ExpenseAmount = Pick<Expense, 'amountMinor' | 'currency'>;

export function replyReloadNotice(previous: ExpenseAmount, latest: ExpenseAmount): string {
  const current = formatMoney(latest.amountMinor, latest.currency);
  const summary =
    previous.currency === latest.currency && previous.amountMinor === latest.amountMinor
      ? `지출 금액은 ${current} 그대로예요.`
      : `이전 금액 ${formatMoney(previous.amountMinor, previous.currency)}, 최신 금액 ${current}.`;
  return `${summary} 다시 제출하기 전에 보관된 내 품목·사유와 첨부를 확인해 주세요.`;
}
