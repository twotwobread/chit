import { Text, View } from 'react-native';
import { v3Text } from './V3Flat';
import { useState } from 'react';
import { FilterChip } from '../design';
import {
  entriesInPeriod,
  groupByLabel,
  periodLabel,
  summarize,
  type Period,
  type ReportEntry,
} from '../trips/spend-report';
import { TripDatePicker } from '../trips/date-picker';
import { todayString } from '../trips/date';
import { formatMoney } from '../trips/quick-expense';
import { V3SectionHeader, V3ListRow } from './SecondaryScreenRows';

const modes = { day: '일별', week: '주별', month: '월별', range: '기간 선택', related: '여행 일차' } as const;
export function SpendPeriodReport({
  rows,
  onOpen,
}: {
  rows: ReportEntry[];
  onOpen: (title: string, rows: ReportEntry[]) => void;
}) {
  const [mode, setMode] = useState<Period | 'range' | 'related'>('day');
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [field, setField] = useState<'start' | 'end' | null>(null);
  const [month, setMonth] = useState(todayString().slice(0, 7) + '-01');
  const groups =
    mode === 'range'
      ? new Map([[start + ' ~ ' + end, entriesInPeriod(rows, start, end)]])
      : groupByLabel(rows, (r) => (mode === 'related' ? r.day : periodLabel(r.date, mode)));
  return (
    <View style={{ gap: 10 }}>
      <V3SectionHeader title="조회 기준" />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {(Object.keys(modes) as (keyof typeof modes)[]).map((key) => (
          <FilterChip
            key={key}
            label={modes[key]}
            tone="accent"
            selected={key === mode}
            onPress={() => {
              setMode(key);
              setField(null);
            }}
          />
        ))}
      </View>
      <Text style={v3Text.caption}>
        {mode === 'related' ? '지출을 연결한 여행 일차 또는 일정 기준이에요.' : '결제일 기준 · 여행 전 결제 포함'}
      </Text>
      {mode === 'range' && (
        <>
          {(['start', 'end'] as const).map((key) => (
            <V3ListRow
              key={key}
              label={key === 'start' ? '시작일' : '종료일'}
              trailing={(key === 'start' ? start : end) || '날짜 선택'}
              disclosure={field === key ? 'collapse' : 'expand'}
              onPress={() => {
                setField(field === key ? null : key);
                setMonth(((key === 'start' ? start : end) || start || todayString()).slice(0, 7) + '-01');
              }}
            />
          ))}
          {field && (
            <TripDatePicker
              label={field === 'start' ? '시작일' : '종료일'}
              helperText="조회할 날짜를 선택하세요."
              month={month}
              minDate={field === 'end' ? start : undefined}
              selectedDate={field === 'start' ? start : end}
              onMonthChange={setMonth}
              onClose={() => setField(null)}
              onSelect={(value) => {
                if (field === 'start') {
                  setStart(value);
                  if (end < value) setEnd('');
                } else setEnd(value);
                setField(null);
              }}
            />
          )}
        </>
      )}
      {mode === 'range' && (!start || !end) ? (
        <Text style={v3Text.caption}>시작일과 종료일을 선택해주세요.</Text>
      ) : (
        [...groups]
          .sort(([a], [b]) => a.localeCompare(b, 'ko', { numeric: true }))
          .map(([label, items]) =>
            items.length ? (
              <V3ListRow
                key={label}
                label={label}
                caption={summarize(items)
                  .map((s) => `${formatMoney(s.total, s.currency)} · ${s.count}건`)
                  .join('\n')}
                disclosure="navigate"
                onPress={() => onOpen(label, items)}
              />
            ) : (
              <Text style={v3Text.caption} key={label}>
                선택한 기간에 지출이 없어요.
              </Text>
            ),
          )
      )}
    </View>
  );
}
