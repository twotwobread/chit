import { expensePayerName } from './expense-payments';
import type {
  DayExpenseListItem,
  GetTripSettlementResponse,
  SettlementCurrencySummary,
  SupportedCurrency,
} from '@i-um/api-contract';

import { formatTripDayDate } from './days';
import { formatMoney } from './quick-expense';
import {
  buildCurrencyRuleNotice,
  buildSettlementDetailBalanceRows,
  buildSettlementDetailTransferRows,
} from './settlement';

import {
  netExpenseAmount,
  buildExpenseEvidence,
  excludedExpenseKind,
  type SettlementEvidence,
} from './settlement-evidence';

// Receipt-style settlement view built only from the server settlement response and
// the stored expense splits. It never recomputes balances/transfers and never sums
// across currencies.

export type SettlementBasisRowViewModel = {
  key: 'total' | 'excluded' | 'target';
  label: string;
  amountLabel: string;
};

export type SettlementReceiptRowViewModel = SettlementEvidence & {
  dateLabel: string;
  shareTotalLabel: string;
};

export type SettlementExcludedRowViewModel = {
  id: string;
  title: string;
  dateLabel: string;
  amountLabel: string;
  payerName: string;
  kindLabel: string;
  settledAmountLabel: string;
};

export type SettlementExcludedGroupViewModel = {
  title: string;
  countLabel: string;
  amountLabel: string;
  rows: SettlementExcludedRowViewModel[];
};

export type SettlementReceiptCurrencySectionViewModel = {
  currency: SupportedCurrency;
  basisRows: SettlementBasisRowViewModel[];
  receipts: SettlementReceiptRowViewModel[];
  excludedGroup: SettlementExcludedGroupViewModel | null;
  people: ReturnType<typeof buildSettlementDetailBalanceRows>;
  transfers: ReturnType<typeof buildSettlementDetailTransferRows>;
};

export type SettlementReceiptViewModel = {
  hero: { title: string };
  /** Why a new request is unavailable. */
  emptyNotice: string | null;
  currencyNotice: string;
  receiptsAvailable: boolean;
  canShare: boolean;
  sections: SettlementReceiptCurrencySectionViewModel[];
};

export function buildSettlementReceiptViewModel({
  expenses,
  settlement,
  ledgerClosed,
}: {
  settlement: GetTripSettlementResponse;
  ledgerClosed: boolean | null;
  /** null when the expense list could not be loaded; receipt rows are then omitted instead of guessed. */
  expenses: DayExpenseListItem[] | null;
}): SettlementReceiptViewModel {
  const summaryByCurrency = new Map(settlement.currencySummaries.map((summary) => [summary.currency, summary]));

  const currencies: SupportedCurrency[] = settlement.currencySummaries.map((summary) => summary.currency);
  for (const expense of expenses ?? []) {
    if (!currencies.includes(expense.currency)) currencies.push(expense.currency);
  }

  const sections = currencies.map((currency) =>
    buildCurrencySection(
      currency,
      summaryByCurrency.get(currency) ?? null,
      expenses ? expenses.filter((expense) => expense.currency === currency) : null,
    ),
  );

  const transferCount = sections.reduce((count, section) => count + section.transfers.length, 0);

  // Suggested transfers describe the calculation even after receipt has been confirmed.
  const blocked = transferCount > 0 && ledgerClosed !== false;
  return {
    hero: {
      title: blocked
        ? '정산 계산 내역'
        : transferCount > 0
          ? `송금 ${transferCount}건으로 정산해요`
          : '정산할 돈이 없어요',
    },
    emptyNotice: blocked
      ? ledgerClosed
        ? '마감 당시 계산한 금액이에요. 송금과 입금 확인 상태는 내 정산에서 확인해 주세요.'
        : '장부 마감 여부를 확인하기 전에는 송금을 요청할 수 없어요. 송금 상태는 내 정산에서 확인해 주세요.'
      : transferCount > 0
        ? null
        : emptyNotice(expenses),
    currencyNotice: buildCurrencyRuleNotice(currencies).helper,
    receiptsAvailable: expenses !== null,
    canShare: transferCount > 0 && !blocked,
    sections,
  };
}

function emptyNotice(expenses: DayExpenseListItem[] | null): string | null {
  if (expenses === null) return null;
  if (expenses.length === 0) return '아직 기록한 지출이 없어요.';
  if (expenses.some((expense) => expense.includeInSettlement)) return '각자 부담한 만큼 결제해 송금할 금액이 없어요.';
  return expenses.every((expense) => excludedExpenseKind(expense) === '개인 지출')
    ? '개인 지출만 있어 송금할 금액이 없어요.'
    : '정산 제외 지출만 있어 송금할 금액이 없어요.';
}

function buildCurrencySection(
  currency: SupportedCurrency,
  summary: SettlementCurrencySummary | null,
  expenses: DayExpenseListItem[] | null,
): SettlementReceiptCurrencySectionViewModel {
  const people = summary ? buildSettlementDetailBalanceRows(summary) : [];
  const transfers = summary ? buildSettlementDetailTransferRows(summary) : [];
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
      transfers,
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
            title: excluded.every((expense) => excludedExpenseKind(expense) === '개인 지출')
              ? '개인 지출 · 제외'
              : '정산 제외 지출',
            countLabel: `${excluded.length}건`,
            amountLabel: formatMoney(excludedMinor, currency),
            rows: excluded.map((expense) => ({
              id: expense.id,
              title: expenseTitle(expense),
              dateLabel: shortDate(expense.expenseDate),
              amountLabel: formatMoney(netExpenseAmount(expense), expense.currency),
              payerName: expensePayerName(expense),
              kindLabel: excludedExpenseKind(expense),
              settledAmountLabel: formatMoney(0, expense.currency),
            })),
          }
        : null,
    people,
    transfers,
  };
}

function receiptRow(expense: DayExpenseListItem): SettlementReceiptRowViewModel {
  const evidence = buildExpenseEvidence(expense);
  return {
    ...evidence,
    dateLabel: shortDate(expense.expenseDate),
    shareTotalLabel: formatMoney(
      evidence.shareRows.reduce((total, split) => total + split.amountMinor, 0),
      expense.currency,
    ),
  };
}

function sumAmounts(expenses: DayExpenseListItem[]): number {
  return expenses.reduce((total, expense) => total + netExpenseAmount(expense), 0);
}

function compareExpenses(left: DayExpenseListItem, right: DayExpenseListItem): number {
  return left.expenseDate.localeCompare(right.expenseDate) || left.createdAt.localeCompare(right.createdAt);
}

function expenseTitle(expense: DayExpenseListItem): string {
  return expense.displayTitle.trim() || expense.place?.name.trim() || '지출';
}

function shortDate(value: string): string {
  return formatTripDayDate(value).slice(5);
}

export function resolveLedgerClosed(
  hasEvent: boolean,
  detailClosed: boolean | undefined,
  previewClosed: boolean | null,
): boolean | null {
  if (detailClosed) return true;
  // Legacy trips without an event have no close preview. Only an explicit open detail permits sharing.
  return hasEvent ? previewClosed : (detailClosed ?? null);
}
