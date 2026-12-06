import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router, type Href } from 'expo-router';
import type { HomeOuting } from '@i-um/api-contract';
import type { HomeViewModel } from '../trips/home';
import { theme } from '../design';
import { albumLayout } from './album-layout';

export function ScheduleAlbum({
  home,
  outings,
  bleed = true,
  onCreate,
  createdKey,
}: {
  onCreate: () => void;
  createdKey: string;
  home: HomeViewModel;
  outings: HomeOuting[];
  bleed?: boolean;
}) {
  const ref = useRef<ScrollView>(null);
  const [viewport, setViewport] = useState(0);
  const [page, setPage] = useState(0);
  const cards = [...home.ongoingTrips, ...home.sections.filter((s) => s.status === 'upcoming').flatMap((s) => s.trips)]
    .map((t) => ({
      key: `trip-${t.id}`,
      kind: '여행',
      title: t.name,
      date: t.startDate,
      meta: [t.meetingContextLabel, t.participantCountLabel].join(' · '),
      route: t.detailPath,
    }))
    .concat(
      outings.map((e) => ({
        key: `outing-${e.id}`,
        kind: '약속',
        title: e.title,
        date: e.startDate,
        meta: e.startTime || '약속',
        route: `/events/${e.id}` as Href,
      })),
    )
    .sort((a, b) => a.date.localeCompare(b.date));
  const gap = theme.space[2],
    { width, stride, inset } = albumLayout(viewport, gap),
    index = Math.max(0, Math.min(page, cards.length - 1));
  const visible = useRef(0);
  useEffect(() => {
    const i = Math.max(0, Math.min(visible.current, cards.length - 1));
    visible.current = i;
    setPage(i);
    ref.current?.scrollTo({ x: i * stride, animated: false });
  }, [stride, cards.length]);
  const target = cards.findIndex((c) => c.key === createdKey);
  const handled = useRef('');
  useEffect(() => {
    if (!viewport || target < 0 || handled.current === createdKey) return;
    const frame = requestAnimationFrame(() => {
      handled.current = createdKey;
      visible.current = target;
      setPage(target);
      ref.current?.scrollTo({ x: target * stride, animated: false });
    });
    return () => cancelAnimationFrame(frame);
  }, [target, viewport, stride, createdKey]);
  const step = (i: number) => {
    if (i < 0 || i >= cards.length) return;
    setPage(i);
    ref.current?.scrollTo({ x: i * stride, animated: true });
  };
  return (
    <View style={{ flex: 1 }}>
      <View style={styles.heading}>
        <Text accessibilityRole="header" style={styles.headingText}>
          다가오는 일정
        </Text>
        {cards.length > 0 && (
          <View style={styles.arrows}>
            <Pressable
              accessibilityRole="button"
              onPress={onCreate}
              style={{ minHeight: 44, justifyContent: 'center' }}
            >
              <Text>＋ 일정 만들기</Text>
            </Pressable>
            {[-1, 1].map((d) => {
              const disabled = !viewport || index + d < 0 || index + d >= cards.length;
              return (
                <Pressable
                  key={d}
                  accessibilityRole="button"
                  accessibilityLabel={d < 0 ? '이전 일정' : '다음 일정'}
                  accessibilityState={{ disabled }}
                  disabled={disabled}
                  onPress={() => step(index + d)}
                  style={styles.arrow}
                >
                  <Text style={{ color: disabled ? theme.color.textFaint : theme.color.textStrong }}>
                    {d < 0 ? '←' : '→'}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        )}
      </View>
      <View
        style={{ flex: 1, marginHorizontal: bleed ? -theme.space[5] : 0 }}
        onLayout={(e) => setViewport(e.nativeEvent.layout.width)}
      >
        {!cards.length ? (
          <View
            style={[styles.card, { flex: 1, marginHorizontal: inset, backgroundColor: theme.color.chit.albumSand }]}
          >
            <Text style={styles.title}>일정을 시작해요</Text>
            <Text style={styles.meta}>약속도 여행도, 모임 없이 만들 수 있어요.</Text>
            <Pressable
              accessibilityRole="button"
              style={{
                alignSelf: 'flex-start',
                borderRadius: 12,
                paddingHorizontal: 16,
                minHeight: 44,
                justifyContent: 'center',
                backgroundColor: theme.color.shellHighest,
              }}
              onPress={onCreate}
            >
              <Text style={{ color: theme.color.surface, fontWeight: '700' }}>＋ 일정 만들기</Text>
            </Pressable>
          </View>
        ) : viewport > 0 ? (
          <ScrollView
            ref={ref}
            horizontal
            snapToInterval={stride}
            decelerationRate="fast"
            showsHorizontalScrollIndicator={false}
            onScroll={(e) => {
              visible.current = Math.max(
                0,
                Math.min(cards.length - 1, Math.round(e.nativeEvent.contentOffset.x / stride)),
              );
              setPage(visible.current);
            }}
            scrollEventThrottle={64}
            contentContainerStyle={{ gap, paddingHorizontal: inset }}
            disableIntervalMomentum
            contentInsetAdjustmentBehavior="never"
          >
            {cards.map((c, i) => (
              <Pressable
                accessibilityRole="button"
                key={c.key}
                onPress={() => (i === index ? router.push(c.route) : step(i))}
                style={[
                  styles.card,
                  {
                    width,
                    backgroundColor: c.kind === '여행' ? theme.color.chit.albumSage : theme.color.chit.albumPeach,
                  },
                ]}
              >
                <Text style={styles.date}>
                  {c.kind}　/　{c.date.slice(5).replace('-', '.')}　
                  {['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'][new Date(c.date + 'T12:00:00').getDay()]}
                </Text>
                <Text style={styles.title} numberOfLines={2}>
                  {c.title}
                </Text>
                <Text style={styles.meta}>{c.meta}</Text>
              </Pressable>
            ))}
          </ScrollView>
        ) : null}
      </View>
    </View>
  );
}
const styles = StyleSheet.create({
  heading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  headingText: { fontWeight: '700', fontSize: theme.font.size.headline, color: theme.color.textStrong },
  arrows: { flexDirection: 'row' },
  arrow: { width: theme.layout.tapMin, minHeight: theme.layout.tapMin, alignItems: 'center', justifyContent: 'center' },
  card: {
    borderWidth: 1,
    borderColor: theme.color.borderDefault,
    borderRadius: theme.radius.lg,
    padding: theme.space[5],
    justifyContent: 'center',
    minHeight: 0,
    gap: theme.space[1],
  },
  date: { fontSize: theme.font.size.caption, color: theme.color.chit.albumDateInk, fontWeight: '700' },
  title: { fontSize: 32, fontWeight: '700', color: theme.color.textStrong, letterSpacing: -1 },
  meta: { fontSize: theme.font.size.body, color: theme.color.textBody },
  empty: { color: theme.color.textMuted, paddingVertical: theme.space[4] },
});
