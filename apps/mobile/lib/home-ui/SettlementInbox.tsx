import { useCallback, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { EventsService, type PersonalSettlementRequest } from '@i-um/api-contract';
import { runAuthenticatedRequest } from '../auth/client';
import { SecondaryButton, theme } from '../design';
import { ledgerMoney } from '../trips/ledger-money';

export function SettlementInbox({
  full = false,
  initialSending = null,
}: { full?: boolean; initialSending?: boolean | null } = {}) {
  const [rows, setRows] = useState<PersonalSettlementRequest[] | null>(null);
  const [error, setError] = useState(false);
  const sequence = useRef(0);
  const [sending, setSending] = useState<boolean | null>(initialSending);
  const load = useCallback(async () => {
    const seq = ++sequence.current;
    setError(false);
    try {
      const result = await runAuthenticatedRequest<PersonalSettlementRequest[]>(() =>
        EventsService.listMySettlementRequests(),
      );
      if (sequence.current === seq) setRows(result);
    } catch {
      if (sequence.current === seq) setError(true);
    }
  }, []);
  useFocusEffect(
    useCallback(() => {
      void load();
      return () => {
        sequence.current++;
      };
    }, [load]),
  );
  const direction = sending ?? (rows?.some((r) => r.sending) || !rows?.length);
  const filtered = rows?.filter((r) => r.sending === direction) ?? [];
  return (
    <View style={[{ gap: theme.space[1] }, !full && { flex: 1.08 }]}>
      <View style={styles.heading}>
        <Text style={styles.title} accessibilityRole="header">
          내 정산
        </Text>
        {!full && (
          <Pressable
            accessibilityRole="button"
            style={styles.control}
            onPress={() =>
              router.push({ pathname: '/settlement-requests', params: { direction: direction ? 'send' : 'receive' } })
            }
          >
            <Text>전체 보기 ›</Text>
          </Pressable>
        )}
      </View>
      <View style={{ flexDirection: 'row', gap: theme.space[2] }}>
        {[true, false].map((d) => (
          <Pressable
            key={String(d)}
            accessibilityRole="tab"
            accessibilityState={{ selected: direction === d }}
            onPress={() => setSending(d)}
            style={[
              styles.tab,
              { backgroundColor: direction === d ? theme.color.shellHighest : theme.color.chit.creamPressed },
            ]}
          >
            <Text style={{ color: direction === d ? theme.color.surface : theme.color.textStrong }}>
              {d ? '보낼 돈' : '받을 돈'}
            </Text>
          </Pressable>
        ))}
      </View>
      <View style={!full && styles.box}>
        {error ? (
          <SecondaryButton label="정산 요청 다시 불러오기" onPress={() => void load()} />
        ) : !rows ? (
          <Text style={styles.message}>정산 요청을 불러오는 중…</Text>
        ) : !filtered.length ? (
          <Text style={styles.message}>요청된 정산이 없습니다.</Text>
        ) : (
          <>
            {(full ? filtered : filtered.slice(0, 3)).map((r) => (
              <Pressable
                key={r.id}
                accessibilityRole="button"
                accessibilityHint="일정 장부에서 내역을 확인합니다"
                onPress={() =>
                  r.tripId
                    ? router.push(`/trips/${r.tripId}/settle`)
                    : r.eventTitle
                      ? router.push(`/events/${r.eventId}/expenses`)
                      : router.push(`/events/${r.eventId}`)
                }
                style={[styles.row, !full && styles.slot]}
              >
                <View style={{ flex: 1 }}>
                  <Text numberOfLines={1} style={{ fontWeight: '700' }}>
                    {r.eventTitle || '일정 정산'}
                  </Text>
                  <Text numberOfLines={1} style={{ color: theme.color.textMuted, fontSize: theme.font.size.caption }}>
                    {r.counterpart}
                    {direction ? '에게' : '에게서'}
                  </Text>
                </View>
                <Text style={{ fontWeight: 'bold' }}>{ledgerMoney(r.amountMinor, r.currency)}</Text>
              </Pressable>
            ))}
            {!full && filtered.length < 3 ? <View style={{ flex: 3 - filtered.length }} /> : null}
          </>
        )}
      </View>
    </View>
  );
}
const styles = StyleSheet.create({
  box: {
    marginHorizontal: theme.space[4] - theme.space[5],
    flex: 1,
    justifyContent: 'center',
    borderRadius: theme.radius.lg,
    backgroundColor: theme.color.surface,
    borderColor: theme.color.borderDefault,
    borderWidth: 1,
    paddingHorizontal: theme.space[4],
  },
  message: { textAlign: 'center', color: theme.color.textMuted },
  slot: { flex: 1, paddingVertical: 0 },
  heading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { fontSize: theme.font.size.title, fontWeight: '700', color: theme.color.textStrong },
  control: { minHeight: theme.layout.tapMin, justifyContent: 'center' },
  tab: {
    minHeight: theme.layout.tapMin,
    paddingHorizontal: theme.space[3],
    justifyContent: 'center',
    borderRadius: theme.radius.md,
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: theme.space[2],
    paddingVertical: theme.space[2],
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: theme.color.borderDefault,
  },
});
