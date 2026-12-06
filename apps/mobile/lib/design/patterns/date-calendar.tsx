import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Calendar, type DateData } from 'react-native-calendars';
import { theme } from '../theme';
import { addMonths, dateFromString, monthString, monthStringFromDate, normalizeMonth } from '../../trips/date';
type CalendarDropdown = 'year' | 'month' | null;

const months = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

export function DateCalendar({
  calendarMonth,
  disabled,
  onMonthChange,
  onSelectDate,
  minDate,
  markedDates,
  markingType,
  yearOptionCount = 10,
}: {
  calendarMonth: string;
  disabled: boolean;
  onMonthChange: (month: string) => void;
  onSelectDate: (date: string) => void;
  minDate?: string;
  yearOptionCount?: number;
  markedDates: NonNullable<React.ComponentProps<typeof Calendar>['markedDates']>;
  markingType?: 'period';
}) {
  const [openDropdown, setOpenDropdown] = useState<CalendarDropdown>(null);
  const monthDate = dateFromString(calendarMonth);
  const boundary = minDate ? dateFromString(minDate) : undefined;
  const selectedYear = monthDate.getFullYear(),
    selectedMonth = monthDate.getMonth() + 1;
  const minYear = boundary?.getFullYear(),
    minMonth = boundary ? boundary.getMonth() + 1 : 1;
  const firstYear = minYear ?? selectedYear - Math.floor(yearOptionCount / 2);
  const yearOptions = Array.from({ length: yearOptionCount }, (_, i) => firstYear + i);
  const canGoPrevious = !boundary || calendarMonth > monthStringFromDate(boundary);
  const clampMonth = (month: string) => (minDate ? normalizeMonth(month, minDate) : month);
  const changeMonth = (nextMonth: string) => {
    onMonthChange(clampMonth(nextMonth));
    setOpenDropdown(null);
  };

  const onCalendarMonthChange = (date: DateData) => {
    onMonthChange(clampMonth(monthString(date.year, date.month)));
  };

  return (
    <View style={styles.calendarCard}>
      <View style={styles.calendarHeader}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="이전 달"
          disabled={!canGoPrevious || disabled}
          onPress={() => changeMonth(addMonths(calendarMonth, -1))}
          style={[styles.calendarNavButton, !canGoPrevious || disabled ? styles.disabledButton : null]}
        >
          <Text style={styles.calendarNavText}>이전</Text>
        </Pressable>
        <View style={styles.calendarTitleGroup}>
          <View style={styles.dropdownRow}>
            <Pressable
              accessibilityRole="button"
              disabled={disabled}
              onPress={() => setOpenDropdown(openDropdown === 'year' ? null : 'year')}
              style={[styles.dropdownButton, disabled ? styles.disabledButton : null]}
            >
              <Text style={styles.dropdownButtonText}>{selectedYear}년</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              disabled={disabled}
              onPress={() => setOpenDropdown(openDropdown === 'month' ? null : 'month')}
              style={[styles.dropdownButton, disabled ? styles.disabledButton : null]}
            >
              <Text style={styles.dropdownButtonText}>{selectedMonth}월</Text>
            </Pressable>
          </View>
        </View>
        <Pressable
          accessibilityRole="button"
          disabled={disabled}
          accessibilityLabel="다음 달"
          onPress={() => changeMonth(addMonths(calendarMonth, 1))}
          style={[styles.calendarNavButton, disabled ? styles.disabledButton : null]}
        >
          <Text style={styles.calendarNavText}>다음</Text>
        </Pressable>
      </View>

      {openDropdown === 'year' ? (
        <View style={styles.optionGrid}>
          {yearOptions.map((year) => {
            const selected = year === selectedYear;
            return (
              <Pressable
                accessibilityRole="button"
                disabled={disabled}
                key={year}
                onPress={() => changeMonth(monthString(year, selectedMonth))}
                style={[
                  styles.optionChip,
                  selected ? styles.optionChipSelected : null,
                  disabled ? styles.disabledButton : null,
                ]}
              >
                <Text style={[styles.optionChipText, selected ? styles.optionChipTextSelected : null]}>{year}년</Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}

      {openDropdown === 'month' ? (
        <View style={styles.optionGrid}>
          {months.map((monthOption) => {
            const optionMonth = monthString(selectedYear, monthOption);
            const monthDisabled = disabled || (selectedYear === minYear && monthOption < minMonth);
            const selected = monthOption === selectedMonth;
            return (
              <Pressable
                accessibilityRole="button"
                disabled={monthDisabled}
                key={monthOption}
                onPress={() => changeMonth(optionMonth)}
                style={[
                  styles.optionChip,
                  selected ? styles.optionChipSelected : null,
                  monthDisabled ? styles.disabledButton : null,
                ]}
              >
                <Text
                  style={[
                    styles.optionChipText,
                    selected ? styles.optionChipTextSelected : null,
                    monthDisabled ? styles.optionChipTextDisabled : null,
                  ]}
                >
                  {monthOption}월
                </Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}

      <Calendar
        current={calendarMonth}
        enableSwipeMonths={!disabled}
        hideArrows
        hideExtraDays
        key={calendarMonth}
        markedDates={markedDates}
        markingType={markingType}
        minDate={minDate}
        onDayPress={(date) => {
          if (!disabled) {
            onSelectDate(date.dateString);
          }
        }}
        onMonthChange={onCalendarMonthChange}
        renderHeader={() => null}
        style={styles.calendar}
        theme={{
          backgroundColor: theme.color.surfaceSunken,
          calendarBackground: theme.color.surfaceSunken,
          dayTextColor: theme.color.textBody,
          monthTextColor: theme.color.textStrong,
          textDayFontFamily: theme.font.family.regular,
          textDayHeaderFontFamily: theme.font.family.semibold,
          textDayHeaderFontWeight: theme.font.weight.semibold,
          textDisabledColor: theme.color.textFaint,
          textSectionTitleColor: theme.color.textMuted,
          todayTextColor: theme.color.uiAccent,
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  calendar: {
    borderRadius: theme.radius.md,
  },
  calendarCard: {
    backgroundColor: theme.color.surfaceSunken,
    borderColor: theme.color.borderSubtle,
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    gap: theme.space[4],
    padding: theme.space[4],
  },
  calendarHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: theme.space[3],
    justifyContent: 'space-between',
  },
  calendarLabel: {
    color: theme.color.textStrong,
    fontFamily: theme.font.family.bold,
    fontWeight: theme.font.weight.bold,
    textAlign: 'center',
  },
  calendarNavButton: {
    alignItems: 'center',
    backgroundColor: theme.color.surface,
    borderColor: theme.color.borderDefault,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    justifyContent: 'center',
    minHeight: theme.layout.tapMin,
    paddingHorizontal: theme.space[3],
  },
  calendarNavText: {
    color: theme.color.textStrong,
    fontFamily: theme.font.family.semibold,
    fontSize: theme.font.size.caption,
    fontWeight: theme.font.weight.semibold,
  },
  calendarPanel: {
    gap: theme.space[4],
  },
  calendarTitleGroup: {
    alignItems: 'center',
    flex: 1,
    gap: theme.space[3],
  },
  disabledButton: {
    opacity: 0.5,
  },
  dropdownButton: {
    backgroundColor: theme.color.surface,
    borderColor: theme.color.borderDefault,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    justifyContent: 'center',
    minHeight: theme.layout.tapMin,
    paddingHorizontal: theme.space[3],
  },
  dropdownButtonText: {
    color: theme.color.textStrong,
    fontFamily: theme.font.family.semibold,
    fontSize: theme.font.size.caption,
    fontWeight: theme.font.weight.semibold,
  },
  dropdownRow: {
    flexDirection: 'row',
    gap: theme.space[2],
  },
  optionChip: {
    backgroundColor: theme.color.surface,
    borderColor: theme.color.borderDefault,
    borderRadius: theme.radius.pill,
    borderWidth: 1,
    justifyContent: 'center',
    minHeight: theme.layout.tapMin,
    paddingHorizontal: theme.space[3],
    paddingVertical: theme.space[2],
  },
  optionChipSelected: {
    backgroundColor: theme.color.surfaceSoft,
    borderColor: theme.color.uiAccent,
  },
  optionChipText: {
    color: theme.color.textBody,
    fontFamily: theme.font.family.semibold,
    fontSize: theme.font.size.caption,
    fontWeight: theme.font.weight.semibold,
  },
  optionChipTextDisabled: {
    color: theme.color.textFaint,
  },
  optionChipTextSelected: {
    color: theme.color.textStrong,
  },
  optionGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: theme.space[2],
  },
});
