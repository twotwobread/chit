import assert from 'node:assert/strict';
import test from 'node:test';

import { buildLedgerBreakdownRows, ledgerExcludedCountLabel, ledgerRowSubtitle } from './ledger-v3';

const section = {
  currency: 'KRW' as const,
  totalMinor: 1200,
  totalAmountLabel: '1,200원',
  includedMinor: 0,
  includedAmountLabel: '0원',
  excludedExpenseCount: 1,
  excludedCountLabel: '1건 제외',
  expenseCount: 1,
};

test('ledger summary uses the approved 제외 N건 wording', () => {
  assert.equal(ledgerExcludedCountLabel(section), '제외 1건');
  assert.equal(ledgerExcludedCountLabel({ ...section, excludedExpenseCount: 0 }), '제외 없음');
});

test('지출 비중 splits real totals into settlement included and excluded rows', () => {
  assert.deepEqual(buildLedgerBreakdownRows(section), [
    { key: 'excluded', label: '정산 제외', countLabel: '1건', amountLabel: '1,200원', ratio: 1 },
  ]);
  assert.deepEqual(
    buildLedgerBreakdownRows({
      ...section,
      totalMinor: 61200,
      includedMinor: 60000,
      expenseCount: 3,
      excludedExpenseCount: 1,
    }),
    [
      { key: 'included', label: '정산 포함', countLabel: '2건', amountLabel: '60,000원', ratio: 60000 / 61200 },
      { key: 'excluded', label: '정산 제외', countLabel: '1건', amountLabel: '1,200원', ratio: 1200 / 61200 },
    ],
  );
});

test('history row subtitle shows date then exclusion or payer', () => {
  assert.equal(
    ledgerRowSubtitle({ dateLabel: '12.31', settlementLabel: '현장 정산 완료', payerLabel: '나 결제' }),
    '12.31  ·  정산 제외',
  );
  assert.equal(
    ledgerRowSubtitle({ dateLabel: '12.31', settlementLabel: null, payerLabel: '민지 결제' }),
    '12.31  ·  민지 결제',
  );
});
