import { useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router, type Href } from 'expo-router';
import type { HomeOuting } from '@i-um/api-contract';
import type { HomeViewModel } from '../trips/home';
import { theme } from '../design';

export function ScheduleAlbum({ home, outings }: { home: HomeViewModel; outings: HomeOuting[] }) {
  const ref = useRef<ScrollView>(null);
  const [viewport, setViewport] = useState(0);
  const [page, setPage] = useState(0);
  const cards = [...home.ongoingTrips, ...home.sections.filter((s) => s.status === 'upcoming').flatMap((s) => s.trips)]
    .map((t) => ({
      key: `trip-${t.id}`,
      title: t.name,
      date: t.startDate,
      meta: [t.meetingContextLabel, t.participantCountLabel].join(' · '),
      route: t.detailPath,
    }))
    .concat(
      outings.map((e) => ({
        key: `outing-${e.id}`,
        title: e.title,
        date: e.startDate,
        meta: e.startTime || '약속',
        route: `/events/${e.id}` as Href,
      })),
    )
    .sort((a, b) => a.date.localeCompare(b.date));
  const gap = theme.space[2],
    multiple = cards.length > 1,
    width = Math.max(1, viewport * (multiple ? 0.91 : 1)),
    stride = width + gap,
    index = Math.max(0, Math.min(page, cards.length - 1));
  const step = (i: number) => {
    if (i < 0 || i >= cards.length) return;
    setPage(i);
    ref.current?.scrollTo({ x: i * stride, animated: true });
  };
  return (
    <View>
      <View style={styles.heading}>
        <Text accessibilityRole="header" style={styles.headingText}>
          다가오는 일정
        </Text>
        <View style={styles.arrows}>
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
      </View>
      <View onLayout={(e) => setViewport(e.nativeEvent.layout.width)}>
        {!cards.length ? (
          <Text style={styles.empty}>다가오는 일정이 없어요.</Text>
        ) : viewport > 0 ? (
          <ScrollView
            ref={ref}
            horizontal
            snapToInterval={stride}
            decelerationRate="fast"
            showsHorizontalScrollIndicator={false}
            onScroll={(e) => setPage(Math.round(e.nativeEvent.contentOffset.x / stride))}
            scrollEventThrottle={64}
            contentContainerStyle={{ gap, paddingRight: multiple ? viewport - width : 0 }}
          >
            {cards.map((c, i) => (
              <Pressable
                accessibilityRole="button"
                key={c.key}
                onPress={() => router.push(c.route)}
                style={[
                  styles.card,
                  { width, backgroundColor: i % 2 ? theme.color.chit.albumSage : theme.color.chit.albumSand },
                ]}
              >
                <Text style={styles.date}>
                  {c.date.slice(5).replace('-', '.')}　
                  {['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'][new Date(c.date + 'T12:00:00').getDay()]}
                </Text>
                <Text style={styles.title}>{c.title}</Text>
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
    minHeight: 136,
    gap: theme.space[1],
  },
  date: { fontSize: theme.font.size.caption, color: theme.color.chit.albumDateInk, fontWeight: '700' },
  title: { fontSize: 32, fontWeight: '700', color: theme.color.textStrong, letterSpacing: -1 },
  meta: { fontSize: theme.font.size.body, color: theme.color.textBody },
  empty: { color: theme.color.textMuted, paddingVertical: theme.space[4] },
});
