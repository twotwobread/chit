import { Pressable, StyleSheet, Text, View } from 'react-native';

import { theme } from '../design';
import type { TodayNavigateAction } from '../trips/today-execution';
import type { TodayDirectionsJumpRow } from '../trips/today-directions-jump';
import { BottomSheet } from './BottomSheet';

/** On-request sheet listing pending places; opening it is the only way later places surface on Today. */
export function TodayDirectionsJumpSheet({
  onClose,
  onNavigate,
  rows,
  visible,
}: {
  visible: boolean;
  rows: TodayDirectionsJumpRow[];
  onClose: () => void;
  onNavigate: (action: TodayNavigateAction) => void;
}) {
  return (
    <BottomSheet flat scrollable onClose={onClose} visible={visible}>
      <View style={styles.body}>
        <Text accessibilityRole="header" style={styles.title}>
          다른 장소로 길찾기
        </Text>
        <Text style={styles.helper}>남은 일정 중 먼저 가고 싶은 곳을 고르면 지도 앱으로 안내해요.</Text>
        {rows.length === 0 ? <Text style={styles.helper}>남은 장소가 없어요.</Text> : null}
        {rows.map((row) => {
          const action = row.action;
          return (
            <Pressable
              accessibilityLabel={row.accessibilityLabel}
              accessibilityRole="button"
              accessibilityState={{ disabled: !action }}
              disabled={!action}
              key={row.itemId}
              onPress={() => {
                if (!action) return;
                onClose();
                onNavigate(action);
              }}
              style={({ pressed }) => [
                styles.row,
                pressed ? styles.rowPressed : null,
                !action ? styles.rowDisabled : null,
              ]}
            >
              <Text style={styles.order}>{row.orderLabel}</Text>
              <View style={styles.copy}>
                <Text style={styles.name}>{row.placeName}</Text>
                <Text style={styles.helper}>{row.helper}</Text>
              </View>
            </Pressable>
          );
        })}
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  body: { gap: theme.space[3] },
  title: { fontFamily: theme.font.family.bold, fontSize: 20, color: theme.color.textStrong },
  helper: { fontFamily: theme.font.family.regular, fontSize: 14, color: theme.color.textMuted },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.space[3],
    minHeight: 48,
    paddingVertical: theme.space[2],
  },
  rowPressed: { backgroundColor: theme.color.v3.coral.bg },
  rowDisabled: { opacity: 0.5 },
  order: {
    fontFamily: theme.font.family.semibold,
    fontSize: 16,
    color: theme.color.v3.accent,
    minWidth: 24,
    textAlign: 'center',
  },
  copy: { flex: 1, gap: 2 },
  name: { fontFamily: theme.font.family.semibold, fontSize: 16, color: theme.color.textStrong },
});
