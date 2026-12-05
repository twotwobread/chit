import { useCallback, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { EventsService, type PersonalSettlementRequest } from '@i-um/api-contract';
import { runAuthenticatedRequest } from '../auth/client';
import { SectionCard, SecondaryButton, FilterChip, theme } from '../design';
import { ledgerMoney } from '../trips/ledger-money';

export function SettlementInbox() {
  const [rows, setRows] = useState<PersonalSettlementRequest[] | null>(null);
  const [error, setError] = useState(false);
  const sequence = useRef(0);
  const [sending, setSending] = useState<boolean | null>(null);
  const [all, setAll] = useState(false);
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
    <SectionCard title="내 정산">
      {error ? (
        <SecondaryButton label="정산 요청 다시 불러오기" onPress={() => void load()} />
      ) : !rows ? (
        <Text>정산 요청을 불러오는 중…</Text>
      ) : (
        <>
          <View style={{ flexDirection: 'row', gap: theme.space[2] }}>
            {[true, false].map((d) => (
              <FilterChip
                key={String(d)}
                label={d ? '보낼 돈' : '받을 돈'}
                selected={direction === d}
                onPress={() => {
                  setSending(d);
                  setAll(false);
                }}
              />
            ))}
          </View>
          {(all ? filtered : filtered.slice(0, 3)).map((r) => (
            <View key={r.id} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: theme.space[2] }}>
              <Text style={{ flexShrink: 1 }}>
                {r.counterpart}
                {direction ? '에게 보낼 돈' : '에게서 받을 돈'}
              </Text>
              <Text style={{ fontWeight: 'bold' }}>{ledgerMoney(r.amountMinor, r.currency)}</Text>
            </View>
          ))}
          {!filtered.length ? <Text>아직 정산 요청이 없어요.</Text> : null}
          {filtered.length > 3 ? (
            <SecondaryButton
              label={all ? '접기' : `전체 보기 · ${filtered.length}건`}
              onPress={() => setAll((v) => !v)}
            />
          ) : null}
        </>
      )}
    </SectionCard>
  );
}
