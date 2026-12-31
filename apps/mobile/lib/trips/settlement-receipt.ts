import type {
  DayExpenseListItem,
  GetTripSettlementResponse,
  SettlementCurrencySummary,
  SupportedCurrency,
} from '@i-um/api-contract';

import { formatTripDayDate } from './days';
import { formatMoney } from './quick-expense';
import { buildSettlementTransferViewModel, type SettlementBalanceRowViewModel } from './settlement';

// Receipt-style settlement view built only from the server settlement response and
// the stored expense splits. It never recomputes balances/transfers and never sums
// across currencies.

export type SettlementBasisRowViewModel = {
  key: 'total' | 'excluded' | 'target';
  label: string;
  amountLabel: string;
};

export type SettlementReceiptShareRowViewModel = {
  displayName: string;
  amountLabel: string;
};

export type SettlementReceiptRowViewModel = {
  id: string;
  title: string;
  dateLabel: string;
  amountLabel: string;
  payerName: string;
  shareRows: SettlementReceiptShareRowViewModel[];
  shareTotalLabel: string;
};

export type SettlementExcludedRowViewModel = {
  id: string;
  title: string;
  dateLabel: string;
  amountLabel: string;
  payerName: string;
  /** '개인 지출' only when the stored split is the payer alone; otherwise '정산 제외'. */
  kindLabel: string;
  settledAmountLabel: string;
};

export type SettlementExcludedGroupViewModel = {
  title: string;
  countLabel: string;
  amountLabel: string;
  rows: SettlementExcludedRowViewModel[];
};

export type SettlementTransferLineViewModel = {
  fromName: string;
  toName: string;
  amountMinor: number;
  amountLabel: string;
};

export type SettlementReceiptCurrencySectionViewModel = {
  currency: SupportedCurrency;
  basisRows: SettlementBasisRowViewModel[];
  receipts: SettlementReceiptRowViewModel[];
  excludedGroup: SettlementExcludedGroupViewModel | null;
  people: SettlementBalanceRowViewModel[];
  transfers: SettlementTransferLineViewModel[];
};

export type SettlementReceiptViewModel = {
  hero: { title: string };
  /** Why there is nothing to send; null while transfers exist or the expense list is unavailable. */
  emptyNotice: string | null;
  currencyNotice: string;
  receiptsAvailable: boolean;
  canShare: boolean;
  sections: SettlementReceiptCurrencySectionViewModel[];
};

export function buildSettlementReceiptViewModel({
  expenses,
  settlement,
}: {
  settlement: GetTripSettlementResponse;
  /** null when the expense list could not be loaded; receipt rows are then omitted instead of guessed. */
  expenses: DayExpenseListItem[] | null;
}): SettlementReceiptViewModel {
  const transferViewModel = buildSettlementTransferViewModel({ settlement });
  const balanceByCurrency = new Map(
    transferViewModel.balanceSections.map((section) => [section.currency, section.rows]),
  );
  const summaryByCurrency = new Map(settlement.currencySummaries.map((summary) => [summary.currency, summary]));

  const currencies: SupportedCurrency[] = settlement.currencySummaries.map((summary) => summary.currency);
  for (const expense of expenses ?? []) {
    if (!currencies.includes(expense.currency)) currencies.push(expense.currency);
  }

  const sections = currencies.map((currency) =>
    buildCurrencySection(
      currency,
      summaryByCurrency.get(currency) ?? null,
      balanceByCurrency.get(currency) ?? [],
      expenses ? expenses.filter((expense) => expense.currency === currency) : null,
    ),
  );

  const transferCount = transferViewModel.totalTransferCount;

  return {
    hero: {
      title: transferCount > 0 ? `송금 ${transferCount}건으로 정산해요` : '정산할 돈이 없어요',
    },
    emptyNotice: transferCount > 0 ? null : emptyNotice(expenses),
    currencyNotice: transferViewModel.currencyRuleNotice.helper,
    receiptsAvailable: expenses !== null,
    canShare: !transferViewModel.requestAction.disabled,
    sections,
  };
}

function emptyNotice(expenses: DayExpenseListItem[] | null): string | null {
  if (expenses === null) return null;
  if (expenses.length === 0) return '아직 기록한 지출이 없어요.';
  if (expenses.some((expense) => expense.includeInSettlement)) return '각자 부담한 만큼 결제해 송금할 금액이 없어요.';
  return expenses.every(isPersonalExpense)
    ? '개인 지출만 있어 송금할 금액이 없어요.'
    : '정산 제외 지출만 있어 송금할 금액이 없어요.';
}

/** A payer-only split is the app's personal expense (wallet "내 돈"); nothing else is called personal. */
export function isPersonalExpense(expense: DayExpenseListItem): boolean {
  const payerId = expense.payer.participantId;
  return (
    payerId !== null &&
    expense.splits.length > 0 &&
    expense.splits.every((split) => split.participant.participantId === payerId)
  );
}

function buildCurrencySection(
  currency: SupportedCurrency,
  summary: SettlementCurrencySummary | null,
  people: SettlementBalanceRowViewModel[],
  expenses: DayExpenseListItem[] | null,
): SettlementReceiptCurrencySectionViewModel {
  const targetMinor = summary?.totalShareMinor ?? 0;
  const targetRow: SettlementBasisRowViewModel = {
    key: 'target',
    label: '정산 대상',
    amountLabel: formatMoney(targetMinor, currency),
  };

  if (expenses === null) {
    return {
      currency,
      basisRows: [targetRow],
      receipts: [],
      excludedGroup: null,
      people,
      transfers: transfersOf(summary, currency),
    };
  }

  const included = expenses.filter((expense) => expense.includeInSettlement).sort(compareExpenses);
  const excluded = expenses.filter((expense) => !expense.includeInSettlement).sort(compareExpenses);
  const totalMinor = sumAmounts(expenses);
  const excludedMinor = sumAmounts(excluded);

  return {
    currency,
    basisRows: [
      { key: 'total', label: '전체 지출', amountLabel: formatMoney(totalMinor, currency) },
      {
        key: 'excluded',
        label: '정산 제외',
        amountLabel: excludedMinor > 0 ? `−${formatMoney(excludedMinor, currency)}` : formatMoney(0, currency),
      },
      targetRow,
    ],
    receipts: included.map((expense) => receiptRow(expense)),
    excludedGroup:
      excluded.length > 0
        ? {
            title: excluded.every(isPersonalExpense) ? '개인 지출 · 제외' : '정산 제외 지출',
            countLabel: `${excluded.length}건`,
            amountLabel: formatMoney(excludedMinor, currency),
            rows: excluded.map((expense) => ({
              id: expense.id,
              title: expenseTitle(expense),
              dateLabel: shortDate(expense.expenseDate),
              amountLabel: formatMoney(expense.amountMinor, expense.currency),
              payerName: displayName(expense.payer.displayName),
              kindLabel: isPersonalExpense(expense) ? '개인 지출' : '정산 제외',
              settledAmountLabel: formatMoney(0, expense.currency),
            })),
          }
        : null,
    people,
    transfers: transfersOf(summary, currency),
  };
}

function receiptRow(expense: DayExpenseListItem): SettlementReceiptRowViewModel {
  const splits = [...expense.splits].sort((left, right) => left.splitOrder - right.splitOrder);
  return {
    id: expense.id,
    title: expenseTitle(expense),
    dateLabel: shortDate(expense.expenseDate),
    amountLabel: formatMoney(expense.amountMinor, expense.currency),
    payerName: displayName(expense.payer.displayName),
    shareRows: splits.map((split) => ({
      displayName: displayName(split.participant.displayName),
      amountLabel: formatMoney(split.amountMinor, expense.currency),
    })),
    shareTotalLabel: formatMoney(
      splits.reduce((total, split) => total + split.amountMinor, 0),
      expense.currency,
    ),
  };
}

function transfersOf(
  summary: SettlementCurrencySummary | null,
  currency: SupportedCurrency,
): SettlementTransferLineViewModel[] {
  return (summary?.suggestedTransfers ?? []).map((transfer) => ({
    fromName: displayName(transfer.fromParticipant.displayName),
    toName: displayName(transfer.toParticipant.displayName),
    amountMinor: transfer.amountMinor,
    amountLabel: formatMoney(transfer.amountMinor, currency),
  }));
}

function sumAmounts(expenses: DayExpenseListItem[]): number {
  return expenses.reduce((total, expense) => total + expense.amountMinor, 0);
}

function compareExpenses(left: DayExpenseListItem, right: DayExpenseListItem): number {
  return left.expenseDate.localeCompare(right.expenseDate) || left.createdAt.localeCompare(right.createdAt);
}

function expenseTitle(expense: DayExpenseListItem): string {
  return expense.displayTitle.trim() || expense.place?.name.trim() || '지출';
}

function displayName(value: string): string {
  return value.trim() || '참여자';
}

function shortDate(value: string): string {
  return formatTripDayDate(value).slice(5);
}
