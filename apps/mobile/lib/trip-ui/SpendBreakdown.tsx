import { useState } from 'react';
import { View } from 'react-native';
import { formatMoney } from '../trips/quick-expense';
import { breakdownGroups, type Breakdown, type ReportEntry } from '../trips/spend-report';
import { V3SectionHeader, V3ListRow } from './SecondaryScreenRows';

export function ExpenseReportRows({ rows }: { rows: ReportEntry[] }) {
  return (
    <>
      {rows.map(({ expense, date, day }) => (
        <V3ListRow
          key={expense.id}
          label={expense.displayTitle}
          caption={`결제일 ${date ?? '미입력'} · ${day}`}
          trailing={formatMoney(expense.amountMinor, expense.currency)}
        />
      ))}
    </>
  );
}

export function SpendBreakdown({
  rows,
  dimension,
  title,
}: {
  rows: ReportEntry[];
  dimension: Breakdown;
  title: string;
}) {
  const [expanded, setExpanded] = useState<string | null>(null);
  return (
    <View style={{ gap: 6 }}>
      <V3SectionHeader title={title} />
      {breakdownGroups(rows, dimension).map(({ label, entries: group, summaries }) => (
        <View key={label}>
          <V3ListRow
            label={label}
            disclosure={expanded === label ? 'collapse' : 'expand'}
            onPress={() => setExpanded(expanded === label ? null : label)}
            caption={summaries
              .map((s) => {
                return `${formatMoney(s.total, s.currency)} · ${s.count}건${dimension === 'category' ? ` · ${s.currency}의 ${s.percentage}%` : ''}`;
              })
              .join('\n')}
          />
          {expanded === label && <ExpenseReportRows rows={group} />}
        </View>
      ))}
    </View>
  );
}
