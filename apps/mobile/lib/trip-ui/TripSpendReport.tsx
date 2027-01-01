import { Text } from 'react-native';
import { v3Text } from './V3Flat';
import { useMemo, useState } from 'react';
import type { ListTripExpensesResponse, TripDay } from '@i-um/api-contract';
import { formatMoney } from '../trips/quick-expense';
import { reportEntries, summarize, type ReportEntry } from '../trips/spend-report';
import { BottomSheet } from './BottomSheet';
import { V3Card, V3SectionHeader, V3ListRow, V3Title } from './SecondaryScreenRows';
import { SpendPeriodReport } from './SpendPeriodReport';
import { ExpenseReportRows, SpendBreakdown } from './SpendBreakdown';

import { MapMemories } from './MapMemories';
import { buildTripMapRouteLayerChips } from '../trips/trip-map';

export function TripSpendReport({
  tripId,
  response,
  days,
}: {
  tripId?: string;
  response: ListTripExpensesResponse;
  days: TripDay[];
}) {
  const [showMemories, setShowMemories] = useState(false);
  const [open, setOpen] = useState(false);
  const [selection, setSelection] = useState<{ title: string; rows: ReportEntry[] } | null>(null);
  const rows = useMemo(() => reportEntries(response, days), [response, days]);
  return (
    <V3Card>
      <V3ListRow
        label="지출 리포트"
        caption="기간 · 여행 일차 · 결제수단"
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
            {tripId && <V3ListRow label="장소별 기록" disclosure="navigate" onPress={() => setShowMemories(true)} />}
            <SpendPeriodReport rows={rows} onOpen={(title, items) => setSelection({ title, rows: items })} />
          </>
        ) : (
          <Text style={v3Text.caption}>지출을 기록하면 기간별 리포트를 볼 수 있어요.</Text>
        ))}
      {showMemories && tripId && (
        <MapMemories
          tripId={tripId}
          days={buildTripMapRouteLayerChips(days)}
          closeLabel="장부로 돌아가기"
          onClose={() => setShowMemories(false)}
        />
      )}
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
          <V3SectionHeader title="지출 내역" />
          <ExpenseReportRows rows={selection.rows} />
        </BottomSheet>
      )}
    </V3Card>
  );
}
