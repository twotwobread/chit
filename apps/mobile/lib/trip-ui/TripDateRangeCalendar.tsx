import { StyleSheet, Text, View } from 'react-native';
import { DateCalendar } from '../design/patterns/date-calendar';
import { theme } from '../design';
import {
  buildTripDateRangeCalendarState,
  buildTripDateRangeMarkedDates,
  type TripDateRangeCalendarValues,
} from '../trips/trip-date-range-calendar';
export function TripDateRangeCalendar({
  calendarMonth,
  disabled,
  onMonthChange,
  onSelectDate,
  today,
  values,
  yearOptionCount = 10,
}: {
  calendarMonth: string;
  disabled: boolean;
  onMonthChange: (month: string) => void;
  onSelectDate: (date: string) => void;
  today: string;
  values: TripDateRangeCalendarValues;
  yearOptionCount?: number;
}) {
  const state = buildTripDateRangeCalendarState(values);
  const markedDates = buildTripDateRangeMarkedDates(values, {
    rangeColor: theme.color.actionPrimary,
    rangeTextColor: theme.color.onActionPrimary,
  });
  return (
    <View style={styles.calendarPanel}>
      <View style={styles.rangeSelectionPanel}>
        <View style={styles.rangeChipRow}>
          <View style={[styles.rangeChip, state.nextSelection === 'startDate' ? styles.rangeChipActive : null]}>
            <Text accessibilityLabel={`시작일 ${values.startDate}`} style={styles.rangeChipValue}>
              {state.startLabel}
            </Text>
          </View>
          <View style={[styles.rangeChip, state.nextSelection === 'endDate' ? styles.rangeChipActive : null]}>
            <Text accessibilityLabel={`종료일 ${values.endDate}`} style={styles.rangeChipValue}>
              {state.endLabel}
            </Text>
          </View>
        </View>
      </View>

      <DateCalendar
        {...{ calendarMonth, disabled, onMonthChange, onSelectDate, yearOptionCount, markedDates }}
        minDate={today}
        markingType="period"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  calendarPanel: {
    gap: theme.space[4],
  },
  rangeChip: {
    backgroundColor: theme.color.surface,
    borderColor: theme.color.borderSubtle,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    flex: 1,
    justifyContent: 'center',
    minHeight: theme.layout.tapMin,
    paddingHorizontal: theme.space[3],
    paddingVertical: theme.space[2],
  },
  rangeChipActive: {
    backgroundColor: theme.color.surfaceSoft,
    borderColor: theme.color.uiAccent,
  },
  rangeChipLabel: {
    color: theme.color.textMuted,
    fontFamily: theme.font.family.semibold,
    fontSize: theme.font.size.micro,
    fontWeight: theme.font.weight.semibold,
  },
  rangeChipRow: {
    flexDirection: 'row',
    gap: theme.space[2],
  },
  rangeChipValue: {
    color: theme.color.textStrong,
    fontFamily: theme.font.family.bold,
    fontSize: theme.font.size.caption,
    fontWeight: theme.font.weight.bold,
  },
  rangeHelper: {
    color: theme.color.textMuted,
    fontFamily: theme.font.family.regular,
    fontSize: theme.font.size.caption,
    lineHeight: 18,
  },
  rangeSelectionPanel: {
    backgroundColor: theme.color.surfaceSunken,
    borderColor: theme.color.borderSubtle,
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    gap: theme.space[3],
    padding: theme.space[3],
  },
});
