import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { theme } from '../design';
import { itineraryWalletColors } from '../design/itinerary-wallet-colors';
import { v3Text } from './V3Flat';

const v3 = theme.color.v3;

export type ItineraryDayTag = { id: string; label: string; dateLabel?: string; statusLabel?: string };

export type ItineraryDayHeaderAction = { accessibilityLabel: string; label: string; onPress: () => void };

/**
 * Mock 01 header: Pretendard Bold date h2 with a muted "여행 정보 ›" span, then day tags.
 * The selected tag is dark with white bold text (`1일차　12.31`); others are white with muted text.
 * Itinerary-only; the shared DayChips stays as-is for map and expense screens.
 */
export function ItineraryDayHeader({
  action,
  days,
  onSelectDay,
  selectedDayId,
  title,
}: {
  action?: ItineraryDayHeaderAction;
  days: ItineraryDayTag[];
  onSelectDay: (dayId: string) => void;
  selectedDayId: string;
  title: string;
}) {
  return (
    <View style={styles.root}>
      <View style={styles.titleRow}>
        <Text accessibilityRole="header" numberOfLines={1} style={[v3Text.h2Num, styles.title]}>
          {title}
        </Text>
        {action ? (
          <Pressable
            accessibilityLabel={action.accessibilityLabel}
            accessibilityRole="link"
            hitSlop={12}
            onPress={action.onPress}
            style={({ pressed }) => (pressed ? styles.pressed : null)}
          >
            <Text style={styles.action}>{action.label}</Text>
          </Pressable>
        ) : null}
      </View>
      <ScrollView
        accessibilityRole="tablist"
        contentContainerStyle={styles.tags}
        horizontal
        showsHorizontalScrollIndicator={false}
      >
        {days.map((day) => {
          const selected = day.id === selectedDayId;
          return (
            <Pressable
              accessibilityLabel={[day.label, day.dateLabel, day.statusLabel].filter(Boolean).join(' ')}
              accessibilityRole="tab"
              accessibilityState={{ selected }}
              key={day.id}
              onPress={() => onSelectDay(day.id)}
              style={({ pressed }) => [
                styles.tag,
                selected ? styles.tagSelected : null,
                pressed ? styles.pressed : null,
              ]}
            >
              <Text numberOfLines={1} style={[styles.tagText, selected ? styles.tagTextSelected : null]}>
                {day.dateLabel ? `${day.label}　${day.dateLabel}` : day.label}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  action: { color: v3.muted, fontFamily: theme.font.family.regular, fontSize: 14, lineHeight: 18 },
  pressed: { opacity: 0.72 },
  // h2 (24dp) → 8 → tags (44dp) → 8 → "오늘의 일정".
  root: { gap: 8, marginBottom: 8 },
  tag: {
    alignItems: 'center',
    backgroundColor: v3.section,
    borderRadius: 14,
    height: 44,
    justifyContent: 'center',
    paddingHorizontal: 15,
  },
  tagSelected: { backgroundColor: itineraryWalletColors.tagSelected },
  tagText: { color: v3.muted, fontFamily: theme.font.family.regular, fontSize: 14, fontVariant: ['tabular-nums'] },
  tagTextSelected: {
    color: v3.button.onPrimary,
    fontFamily: theme.font.family.bold,
    fontWeight: theme.font.weight.bold,
  },
  tags: { gap: 8 },
  title: { flex: 1, marginRight: 12 },
  titleRow: { alignItems: 'center', flexDirection: 'row', height: 24, marginHorizontal: 0 },
});
