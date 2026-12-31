import { useCallback, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { CheckCheck } from 'lucide-react-native';
import { EventsService, type PersonalSettlementRequest } from '@i-um/api-contract';
import { runAuthenticatedRequest } from '../auth/client';
import { theme } from '../design';
import { ledgerSettlementColors } from '../design/ledger-settlement-colors';
import { V3Button, V3Card, V3CenterText, V3ListRow, V3Title } from '../trip-ui/SecondaryScreenRows';
import { ledgerMoney } from '../trips/ledger-money';

const v3 = theme.color.v3;
const lc = ledgerSettlementColors;

type InboxDirection = boolean | 'done';

export function SettlementInbox({ initialSending = true }: { initialSending?: boolean } = {}) {
  const [rows, setRows] = useState<PersonalSettlementRequest[] | null>(null);
  const [error, setError] = useState(false);
  const sequence = useRef(0);
  const [direction, setDirection] = useState<InboxDirection>(initialSending);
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
  const filtered = rows?.filter((r) => r.sending === direction) ?? [];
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
      {direction === 'done' ? (
        <InboxEmpty direction="done" />
      ) : error ? (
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
              accessibilityHint="일정 장부에서 내역을 확인합니다"
              caption={`${r.counterpart}${direction ? '에게' : '에게서'}`}
              disclosure="navigate"
              key={r.id}
              label={r.eventTitle || '일정 정산'}
              onPress={() =>
                r.tripId
                  ? router.push(`/trips/${r.tripId}/settle`)
                  : r.eventTitle
                    ? router.push(`/events/${r.eventId}/expenses`)
                    : router.push(`/events/${r.eventId}`)
              }
              trailing={ledgerMoney(r.amountMinor, r.currency)}
              trailingTone="strong"
            />
          ))}
        </V3Card>
      )}
    </View>
  );
}

function tabLabel(direction: InboxDirection): string {
  if (direction === 'done') return '정산 완료';
  return direction ? '보낼 돈' : '받을 돈';
}

// The API exposes only open send/receive requests, so the completed tab never shows guessed history.
const emptyCopy = {
  send: { title: '보낼 돈이 없어요', helper: '새 정산 요청이 오면 여기에 보여요.' },
  receive: { title: '받을 돈이 없어요', helper: '내가 정산을 요청하면 여기에 보여요.' },
  done: { title: '완료된 정산이 없어요', helper: '송금을 마친 정산은 각 장부에서 확인할 수 있어요.' },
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
