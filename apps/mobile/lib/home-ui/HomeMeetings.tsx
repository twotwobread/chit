import { useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import type { MeetingListItem } from '@i-um/api-contract';
import { listMeetings } from '../trips/meeting-api';
import { theme } from '../design';
import type { SheetLaunch } from './CreationSheet';
export function HomeMeetings({
  revision,
  open,
}: {
  revision: number;
  open: (s: SheetLaunch, rows?: MeetingListItem[]) => void;
}) {
  const [rows, setRows] = useState<MeetingListItem[] | null>(null),
    [error, setError] = useState(false),
    [retry, setRetry] = useState(0);
  useFocusEffect(
    useCallback(() => {
      let active = true;
      setError(false);
      void listMeetings()
        .then((r) => {
          if (active) setRows(r.meetings.filter((m) => m.visibility === 'saved'));
        })
        .catch(() => {
          if (active) setError(true);
        });
      return () => {
        active = false;
      };
      // Both counters explicitly invalidate this focus-scoped request.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [revision, retry]),
  );
  return (
    <View style={{ flex: 1 }}>
      <View style={styles.heading}>
        <Text accessibilityRole="header" style={styles.title}>
          내 모임
        </Text>
        {!!rows?.length && (
          <Pressable style={styles.action} accessibilityRole="button" onPress={() => open({ type: 'group' })}>
            <Text>＋ 모임 만들기</Text>
          </Pressable>
        )}
      </View>
      <View style={styles.box}>
        <ScrollView keyboardShouldPersistTaps="handled" bounces={false}>
          {error ? (
            <Pressable style={styles.action} onPress={() => setRetry((v) => v + 1)}>
              <Text>모임 다시 불러오기</Text>
            </Pressable>
          ) : !rows ? (
            <Text>모임을 불러오는 중…</Text>
          ) : rows.length ? (
            <>
              {rows.slice(0, 2).map((m) => (
                <Pressable
                  accessibilityRole="button"
                  key={m.id}
                  style={styles.action}
                  onPress={() => open({ type: 'choose', meeting: m })}
                >
                  <Text numberOfLines={1} style={{ fontWeight: '700' }}>
                    {m.name}
                  </Text>
                  {m.description ? (
                    <Text numberOfLines={1} style={{ color: theme.color.textMuted }}>
                      {m.description}
                    </Text>
                  ) : null}
                </Pressable>
              ))}
              {rows.length > 2 && (
                <Pressable style={styles.action} onPress={() => open({ type: 'groups' }, rows)}>
                  <Text>전체 모임 보기 ›</Text>
                </Pressable>
              )}
            </>
          ) : (
            <>
              <Text style={{ color: theme.color.textMuted }}>자주 만나는 사람들과 일정을 모아보세요.</Text>
              <Pressable accessibilityRole="button" style={styles.action} onPress={() => open({ type: 'group' })}>
                <Text style={{ fontWeight: '700' }}>모임 만들기</Text>
              </Pressable>
            </>
          )}
        </ScrollView>
      </View>
    </View>
  );
}
const styles = StyleSheet.create({
  heading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44 },
  title: { fontSize: theme.font.size.headline, fontWeight: '700' },
  box: {
    flexShrink: 1,
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    borderColor: theme.color.borderDefault,
    backgroundColor: theme.color.surface,
    paddingHorizontal: 16,
    paddingVertical: 12,
    marginHorizontal: -4,
  },
  action: { minHeight: 44, justifyContent: 'center' },
});
