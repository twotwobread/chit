import { type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Clock } from 'lucide-react-native';

import { Badge, InlineAction, PlaceTag, theme } from '../design';
import { CompactActionRow } from './CompactActionRow';
import { SwipeActionRow } from './SwipeActionRow';
import { buildItinerarySegments, itineraryDurationLabel, type ItineraryTimelineItem } from './itinerary-segments';

export {
  buildItinerarySegments,
  type ItineraryTimelineItem,
  type ItineraryTimelineSegment,
} from './itinerary-segments';

export type ItineraryTimelineProps = {
  items: ItineraryTimelineItem[];
  emptyTitle?: string;
  emptyHelper?: string;
  onLongPressItem?: (item: ItineraryTimelineItem) => void;
  onPressItem?: (item: ItineraryTimelineItem) => void;
  onPressLodgingBadge?: (item: ItineraryTimelineItem) => void;
  getItemAccessibilityLabel?: (item: ItineraryTimelineItem) => string;
  onItemNameRef?: (item: ItineraryTimelineItem, node: Text | null) => void;
  renderActions?: (item: ItineraryTimelineItem) => ReactNode;
  renderSwipeAction?: (item: ItineraryTimelineItem) => ReactNode;
  swipeActionWidth?: number;
};

export function ItineraryTimeline({
  items,
  emptyTitle = '아직 등록된 일정이 없어요',
  emptyHelper = '일차를 선택하거나 장소를 추가하면 일정이 여기에 보여요.',
  ...actions
}: ItineraryTimelineProps) {
  if (!items.length)
    return (
      <View style={styles.empty}>
        <Clock color={theme.color.textMuted} size={20} />
        <Text style={styles.name}>{emptyTitle}</Text>
        <Text style={styles.meta}>{emptyHelper}</Text>
      </View>
    );
  return (
    <View>
      {buildItinerarySegments(items).map(({ id, item }) => (
        <PlannerRow key={id} item={item} {...actions} />
      ))}
    </View>
  );
}

function PlannerRow({
  item,
  onPressItem,
  onLongPressItem,
  onPressLodgingBadge,
  getItemAccessibilityLabel,
  onItemNameRef,
  renderActions,
  renderSwipeAction,
  swipeActionWidth,
}: Omit<ItineraryTimelineProps, 'items'> & { item: ItineraryTimelineItem }) {
  const duration = item.startTime ? itineraryDurationLabel(item.startTime, item.endTime) : null;
  const next = item.status === 'next';
  const done = item.status === 'done' || item.status === 'skipped';
  const swipeAction = renderSwipeAction?.(item);
  const row = (
    <CompactActionRow
      accessibilityLabel={getItemAccessibilityLabel?.(item)}
      accessibilityHint={onLongPressItem ? '길게 누르면 순서 변경을 시작해요.' : undefined}
      onLongPress={onLongPressItem ? () => onLongPressItem(item) : undefined}
      onPress={onPressItem ? () => onPressItem(item) : undefined}
      pressedStyle={styles.pressed}
      style={[styles.row, next && styles.next]}
    >
      <View style={styles.timeColumn}>
        <Text style={styles.time}>{item.startTime || '미정'}</Text>
      </View>
      <View style={styles.body}>
        <Text ref={(node) => onItemNameRef?.(item, node)} style={[styles.name, done && styles.done]}>
          {item.name}
        </Text>
        <View style={styles.details}>
          {next ? <Badge label="다음" solid tone="primary" /> : null}
          {done ? <Badge label={item.status === 'done' ? '완료' : '건너뜀'} tone="neutral" /> : null}
          <PlaceTag type={item.type} />
          {item.area ? <Text style={styles.meta}>{item.area}</Text> : null}
          {item.lodgingBadgeLabel ? (
            onPressLodgingBadge ? (
              <InlineAction
                accessibilityLabel={`${item.name} 대표 숙소 관리`}
                label={item.lodgingBadgeLabel}
                onPress={() => onPressLodgingBadge(item)}
                tone="primary"
              />
            ) : (
              <Badge label={item.lodgingBadgeLabel} tone="primary" />
            )
          ) : null}
        </View>
        {item.endTime ? (
          <Text style={styles.meta}>
            {item.endTime}까지{duration ? ` · ${duration}` : ''}
          </Text>
        ) : null}
        {item.note ? <Text style={styles.meta}>{item.note}</Text> : null}
        {item.legLabel ? <Text style={styles.meta}>{item.legLabel}</Text> : null}
        {renderActions?.(item)}
      </View>
    </CompactActionRow>
  );
  return swipeAction ? (
    <SwipeActionRow actionWidth={swipeActionWidth} renderRightAction={() => swipeAction}>
      {row}
    </SwipeActionRow>
  ) : (
    row
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: theme.space[4],
    backgroundColor: theme.color.surface,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: theme.color.borderDefault,
    paddingHorizontal: theme.space[4],
    paddingVertical: theme.space[5],
    minHeight: theme.layout.tapMin,
  },
  next: { backgroundColor: theme.color.surfaceSoft },
  timeColumn: { minWidth: 50, maxWidth: '35%' },
  time: {
    fontSize: theme.font.size.body,
    color: theme.color.textStrong,
    fontFamily: theme.font.family.bold,
    fontVariant: ['tabular-nums'],
  },
  body: { flex: 1, minWidth: 0, gap: theme.space[2] },
  name: {
    color: theme.color.textStrong,
    fontSize: theme.font.size.subhead,
    fontFamily: theme.font.family.bold,
    fontWeight: theme.font.weight.bold,
  },
  done: { color: theme.color.textMuted, textDecorationLine: 'line-through' },
  details: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: theme.space[2] },
  meta: { color: theme.color.textMuted, fontSize: theme.font.size.caption },
  pressed: { opacity: 0.72 },
  empty: { alignItems: 'center', padding: theme.space[6], gap: theme.space[2] },
});
