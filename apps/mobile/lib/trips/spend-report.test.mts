import test from 'node:test';
import assert from 'node:assert/strict';
import { periodLabel, reportEntries, groupReport, summarize } from './spend-report.ts';

const base = {
  expenseDate: '2025-12-31',
  amountMinor: 300,
  currency: 'USD',
  includeInSettlement: true,
  paymentMethod: 'card',
  expenseCategory: 'food',
  expenseKind: 'regular',
  splits: [],
  payer: { participantId: 'a' },
};
const entries = () =>
  reportEntries(
    {
      days: [{ tripDayId: 'a', expenses: [base] }],
      tripExpenses: [{ ...base, expenseDate: '', currency: 'JPY', includeInSettlement: false }],
    },
    [{ id: 'a', date: '2026-01-05', dayOrder: 1 }],
  );

test('선결제와 결제일 누락을 연결된 Day와 독립적으로 보존한다', () => {
  const rows = entries();
  assert.deepEqual(
    rows.map((r) => [r.date, r.day]),
    [
      ['2025-12-31', 'Day 1 · 2026-01-05'],
      [null, '여행 전체'],
    ],
  );
  assert.equal(periodLabel(null, 'month'), '결제일 미입력');
  assert.equal(periodLabel('2026-01-04', 'week'), '2025-12-29 ~ 2026-01-04');
  assert.equal(periodLabel('2026-01-05', 'month'), '2026-01');
});

test('통화별 금액과 정산 포함·제외를 보존하고 빈 결과를 처리한다', () => {
  assert.deepEqual(summarize(entries()), [
    { currency: 'USD', total: 300, included: 300, excluded: 0, count: 1 },
    { currency: 'JPY', total: 300, included: 0, excluded: 300, count: 1 },
  ]);
  assert.deepEqual(summarize([]), []);
});

test('결제수단 누락과 공금·공동·개인 분류, 카테고리 상세에 원본 행을 유지한다', () => {
  const [row] = entries();
  const rows = [
    row,
    { ...row, expense: { ...base, paymentMethod: undefined, expenseKind: 'public_fund' } },
    { ...row, expense: { ...base, splits: [{ participant: { participantId: 'a' } }] } },
  ];
  assert.deepEqual([...groupReport(rows, 'method').keys()], ['카드', '미입력']);
  assert.deepEqual([...groupReport(rows, 'kind').keys()], ['공동 지출', '공금 지출', '개인 지출']);
  assert.equal([...groupReport(rows, 'category').values()][0].length, 3);
});

test('서버의 빈 날짜 표기와 잘못된 달력 날짜는 결제일 미입력으로 남긴다', () => {
  for (const expenseDate of ['0001-01-01', '2026-02-30', null, undefined]) {
    const [row] = reportEntries({ days: [], tripExpenses: [{ ...base, expenseDate }] }, []);
    assert.equal(row.date, null);
  }
});

test('선택 기간은 양쪽 경계를 포함하고 결제일 누락을 제외한다', async () => {
  const { entriesInPeriod } = await import('./spend-report.ts');
  const [row, undated] = entries();
  const january = { ...row, date: '2026-01-01' };
  const rows = [row, january, undated];
  assert.deepEqual(entriesInPeriod(rows, '2025-12-31', '2026-01-01'), [row, january]);
  assert.deepEqual(entriesInPeriod(rows, '2026-02-01', '2026-02-28'), []);
});

test('카테고리 비율의 분모는 같은 통화의 선택 범위 합계다', async () => {
  const { breakdownGroups } = await import('./spend-report.ts');
  const [usd, jpy] = entries();
  const other = { ...usd, expense: { ...usd.expense, expenseCategory: 'transport', amountMinor: 900 } };
  const groups = breakdownGroups([usd, jpy, other], 'category');
  assert.deepEqual(
    groups[0].summaries.map((s) => [s.currency, s.percentage]),
    [
      ['USD', 25],
      ['JPY', 100],
    ],
  );
});

test('report labels avoid the negative margin reserved for hero headings', async () => {
  const { readFileSync } = await import('node:fs');
  for (const component of ['SpendPeriodReport', 'SpendBreakdown', 'TripSpendReport']) {
    const text = readFileSync(new URL('../trip-ui/' + component + '.tsx', import.meta.url), 'utf8');
    assert.doesNotMatch(text, /<V3Label[ >]/);
  }
});
