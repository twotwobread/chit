import { useMemo, useState } from 'react';
import type { ListTripExpensesResponse, TripDay } from '@i-um/api-contract';
import { formatMoney } from '../trips/quick-expense';
import { reportEntries, summarize, type ReportEntry } from '../trips/spend-report';
import { BottomSheet } from './BottomSheet';
import { V3Card, V3Label, V3ListRow, V3Title } from './SecondaryScreenRows';
import { SpendPeriodReport } from './SpendPeriodReport';
import { ExpenseReportRows, SpendBreakdown } from './SpendBreakdown';

export function TripSpendReport({ response, days }: { response: ListTripExpensesResponse; days: TripDay[] }) {
  const [open, setOpen] = useState(false);
  const [selection, setSelection] = useState<{ title: string; rows: ReportEntry[] } | null>(null);
  const rows = useMemo(() => reportEntries(response, days), [response, days]);
  return (
    <V3Card>
      <V3ListRow
        label="지출 리포트"
        caption="기간 · 관련 Day · 결제수단"
        disclosure={open ? 'collapse' : 'expand'}
        onPress={() => setOpen(!open)}
      />
      {open &&
        (rows.length ? (
          <>
            <V3ListRow
              label="여행 지출 전체 보기"
              disclosure="navigate"
              onPress={() => setSelection({ title: '여행 지출 전체', rows })}
            />
            <SpendPeriodReport rows={rows} onOpen={(title, items) => setSelection({ title, rows: items })} />
          </>
        ) : (
          <V3Label>지출을 기록하면 기간별 리포트를 볼 수 있어요.</V3Label>
        ))}
      {selection && (
        <BottomSheet flat scrollable visible onClose={() => setSelection(null)}>
          <V3Title>{selection.title}</V3Title>
          {summarize(selection.rows).map((s) => (
            <V3ListRow
              key={s.currency}
              label={`${s.currency} 합계 · ${formatMoney(s.total, s.currency)} · ${s.count}건`}
              caption={`정산 포함 ${formatMoney(s.included, s.currency)} · 제외 ${formatMoney(s.excluded, s.currency)}`}
            />
          ))}
          <SpendBreakdown title="지출 유형" dimension="kind" rows={selection.rows} />
          <SpendBreakdown title="카테고리" dimension="category" rows={selection.rows} />
          <SpendBreakdown title="결제수단" dimension="method" rows={selection.rows} />
          <V3Label>지출 내역</V3Label>
          <ExpenseReportRows rows={selection.rows} />
        </BottomSheet>
      )}
    </V3Card>
  );
}
