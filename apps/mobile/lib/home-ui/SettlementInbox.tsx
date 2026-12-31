import { useCallback, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { CheckCheck } from 'lucide-react-native';
import { EventsService, type PersonalSettlementRequest } from '@i-um/api-contract';
import { runAuthenticatedRequest } from '../auth/client';
import { theme } from '../design';
import { ledgerSettlementColors } from '../design/ledger-settlement-colors';
import { BottomSheet } from '../trip-ui/BottomSheet';
import { V3Button, V3Card, V3CenterText, V3ListRow, V3Title } from '../trip-ui/SecondaryScreenRows';
import { ledgerMoney } from '../trips/ledger-money';
import { inboxTab, transferAction, transferLabel } from './transfer-inbox';

const v3 = theme.color.v3;
const lc = ledgerSettlementColors;

type InboxDirection = boolean | 'done';

export function SettlementInbox({ initialSending = true }: { initialSending?: boolean } = {}) {
  const [rows, setRows] = useState<PersonalSettlementRequest[] | null>(null);
  const [error, setError] = useState(false);
  const [selectedId, select] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const [actionError, setActionError] = useState(false);
  const selected = rows?.find((row) => row.id === selectedId);
  const action = selected && transferAction(selected);
  const sequence = useRef(0);
  const [direction, setDirection] = useState<InboxDirection>(initialSending);
  const load = useCallback(async () => {
    const seq = ++sequence.current;
    setError(false);
    setRows(null);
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
  async function record() {
    if (!selected || !action || lock.current) return;
    lock.current = true;
    setBusy(true);
    try {
      await runAuthenticatedRequest(() =>
        action === 'sent'
          ? EventsService.markSettlementSent(selected.id)
          : EventsService.confirmSettlementReceipt(selected.id),
      );
      select(null);
      if (action === 'confirmed') setDirection('done');
      await load();
    } catch {
      setActionError(true);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  const filtered = rows?.filter((r) => inboxTab(r) === direction) ?? [];
  return (
    <View>
      <V3Title>내 정산</V3Title>
      <View accessibilityRole="tablist" style={styles.tags}>
        {([true, false, 'done'] as const).map((d) => {
          const selected = direction === d;
          return (
            <Pressable
              key={String(d)}
              accessibilityRole="tab"
              accessibilityState={{ selected }}
              onPress={() => setDirection(d)}
              style={[styles.tab, selected ? styles.tabSelected : null]}
            >
              <Text style={[styles.tabLabel, selected ? styles.tabLabelSelected : null]}>{tabLabel(d)}</Text>
            </Pressable>
          );
        })}
      </View>
      {error ? (
        <V3Card style={styles.card}>
          <V3CenterText>정산 요청을 불러오지 못했어요.</V3CenterText>
          <V3Button label="정산 요청 다시 불러오기" onPress={() => void load()} tone="plain" />
        </V3Card>
      ) : !rows ? (
        <Text accessibilityLiveRegion="polite" style={styles.message}>
          정산 요청을 불러오는 중…
        </Text>
      ) : !filtered.length ? (
        <InboxEmpty direction={direction} />
      ) : (
        <V3Card style={styles.card}>
          {filtered.map((r) => (
            <V3ListRow
              accessibilityHint="정산 상세와 가능한 작업을 엽니다"
              caption={`${r.counterpart}${r.sending ? '에게' : '에게서'} · ${transferLabel[r.status]}`}
              disclosure="navigate"
              key={r.id}
              label={r.eventTitle || '일정 정산'}
              onPress={() => {
                setActionError(false);
                select(r.id);
              }}
              trailing={ledgerMoney(r.amountMinor, r.currency)}
              trailingTone="strong"
            />
          ))}
        </V3Card>
      )}
      {selected && (
        <BottomSheet
          visible
          flat
          scrollable
          presentation="shortDetail"
          onClose={() => {
            if (!busy) select(null);
          }}
        >
          <V3Title>{selected.eventTitle || '일정 정산'}</V3Title>
          <V3CenterText>
            {`${selected.counterpart}${selected.sending ? '에게' : '에게서'} · ${ledgerMoney(selected.amountMinor, selected.currency)}`}
          </V3CenterText>
          <V3CenterText>{transferLabel[selected.status]}</V3CenterText>
          {actionError ? (
            <>
              <Text accessibilityRole="alert" style={styles.message}>
                처리 결과를 확인할 수 없어요. 최신 상태를 다시 불러와 주세요.
              </Text>
              <V3Button
                label="최신 상태 불러오기"
                onPress={() => {
                  select(null);
                  void load();
                }}
              />
            </>
          ) : action ? (
            <>
              <V3CenterText>
                {action === 'sent' ? '직접 송금한 뒤 기록해 주세요.' : '계좌에 입금된 금액을 확인해 주세요.'}
              </V3CenterText>
              <V3Button
                label={action === 'sent' ? '보냈어요' : '입금을 확인했어요'}
                loading={busy}
                onPress={() => void record()}
              />
            </>
          ) : (
            <V3Button
              label="상태 새로고침"
              tone="plain"
              onPress={() => {
                void load();
              }}
            />
          )}
          <V3Button
            label="일정 장부 열기"
            tone="plain"
            disabled={busy}
            onPress={() => {
              select(null);
              router.push(
                selected.tripId ? `/trips/${selected.tripId}/settle` : `/events/${selected.eventId}/expenses`,
              );
            }}
          />
        </BottomSheet>
      )}
    </View>
  );
}

function tabLabel(direction: InboxDirection): string {
  if (direction === 'done') return '정산 완료';
  return direction ? '보낼 돈' : '받을 돈';
}

const emptyCopy = {
  send: { title: '보낼 돈이 없어요', helper: '새 정산 요청이 오면 여기에 보여요.' },
  receive: { title: '받을 돈이 없어요', helper: '받을 정산 요청이 생기면 여기에 보여요.' },
  done: { title: '완료된 정산이 없어요', helper: '받는 사람이 입금을 확인하면 여기에 보여요.' },
} as const;

/** `.empty`: cardless centred state 110dp below the tags with a 60dp mint hero. */
function InboxEmpty({ direction }: { direction: InboxDirection }) {
  const copy = emptyCopy[direction === 'done' ? 'done' : direction ? 'send' : 'receive'];
  return (
    <View accessible accessibilityLabel={`${copy.title}. ${copy.helper}`} style={styles.empty}>
      <View style={styles.emptyHero}>
        <CheckCheck color={v3.mint.fg} size={42} strokeWidth={2} />
      </View>
      <Text style={styles.emptyTitle}>{copy.title}</Text>
      <Text style={styles.emptyText}>{copy.helper}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    marginVertical: 12,
  },
  empty: {
    alignItems: 'center',
    marginTop: 110,
  },
  emptyHero: {
    alignItems: 'center',
    borderRadius: 32,
    height: 60,
    justifyContent: 'center',
    marginVertical: 8,
    width: 60,
    backgroundColor: v3.mint.bg,
  },
  emptyText: {
    color: lc.emptyText,
    fontFamily: theme.font.family.regular,
    fontSize: 16,
    lineHeight: 23,
    textAlign: 'center',
  },
  emptyTitle: {
    color: lc.emptyTitle,
    fontFamily: theme.font.family.display,
    fontSize: 19,
    lineHeight: 24,
    marginBottom: 10,
    marginTop: 12,
  },
  message: {
    color: v3.muted,
    fontFamily: theme.font.family.regular,
    fontSize: 14,
    marginTop: 40,
    textAlign: 'center',
  },
  tab: {
    backgroundColor: v3.section,
    borderRadius: 14,
    justifyContent: 'center',
    minHeight: 44,
    paddingHorizontal: 15,
  },
  tabLabel: {
    color: v3.muted,
    fontFamily: theme.font.family.bold,
    fontSize: 14,
    fontWeight: theme.font.weight.bold,
  },
  tabLabelSelected: {
    color: v3.button.onPrimary,
  },
  tabSelected: {
    backgroundColor: lc.tagSelected,
  },
  tags: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 12,
  },
});
