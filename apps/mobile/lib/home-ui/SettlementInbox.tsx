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
    <View style={{ gap: theme.space[2] }}>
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
      {error ? (
        <SecondaryButton label="정산 요청 다시 불러오기" onPress={() => void load()} />
      ) : !rows ? (
        <Text>정산 요청을 불러오는 중…</Text>
      ) : (
        <>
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
          {(full ? filtered : filtered.slice(0, 3)).map((r) => (
            <View key={r.id} style={styles.row}>
              <Text style={{ flexShrink: 1 }}>
                {r.counterpart}
                {direction ? '에게 보낼 돈' : '에게서 받을 돈'}
              </Text>
              <Text style={{ fontWeight: 'bold' }}>{ledgerMoney(r.amountMinor, r.currency)}</Text>
            </View>
          ))}
          {!filtered.length ? <Text>아직 정산 요청이 없어요.</Text> : null}
        </>
      )}
    </View>
  );
}
const styles = StyleSheet.create({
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
