import { useState, type ReactNode } from 'react';
import { StyleSheet, Text, View, type AccessibilityActionEvent } from 'react-native';
import { Clock, GripVertical } from 'lucide-react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';

import { theme } from '../design';
import { itineraryWalletColors } from '../design/itinerary-wallet-colors';
import { ITINERARY_DRAG_LONG_PRESS_MS, directReorderCopy, resolveHandleKeyDelta } from '../trips/direct-reorder';
import { CompactActionRow } from './CompactActionRow';
import { PlaceTypeIconTile } from './PlaceTypeIcon';
import { SwipeActionRow } from './SwipeActionRow';
import { buildItinerarySegments, itineraryDurationLabel, type ItineraryTimelineItem } from './itinerary-segments';

export {
  buildItinerarySegments,
  type ItineraryTimelineItem,
  type ItineraryTimelineSegment,
} from './itinerary-segments';

/** Direct reorder from the row handle: hold 350ms then drag, or step with keyboard / assistive actions. */
export type ItineraryTimelineReorder = {
  activeItemId: string | null;
  disabled: boolean;
  onDragStart: (item: ItineraryTimelineItem) => void;
  onDragMove: (item: ItineraryTimelineItem, translationY: number, absoluteY: number) => void;
  /** `committed` is false when the system cancelled the gesture; the draft is then discarded. */
  onDragEnd: (item: ItineraryTimelineItem, committed: boolean) => void;
  onRowLayout: (item: ItineraryTimelineItem, height: number) => void;
  onStep: (item: ItineraryTimelineItem, delta: -1 | 1) => void;
};

export type ItineraryTimelineProps = {
  items: ItineraryTimelineItem[];
  hideLegLabels?: boolean;
  legLabels?: ReadonlyMap<string, string>;
  emptyTitle?: string;
  emptyHelper?: string;
  onLongPressItem?: (item: ItineraryTimelineItem) => void;
  onPressItem?: (item: ItineraryTimelineItem) => void;
  onPressLodgingBadge?: (item: ItineraryTimelineItem) => void;
  getItemAccessibilityLabel?: (item: ItineraryTimelineItem) => string;
  onItemNameRef?: (item: ItineraryTimelineItem, node: Text | null) => void;
  renderActions?: (item: ItineraryTimelineItem) => ReactNode;
  renderSwipeAction?: (item: ItineraryTimelineItem) => ReactNode;
  reorder?: ItineraryTimelineReorder;
  swipeActionWidth?: number;
};

export function ItineraryTimeline({
  items,
  emptyTitle = '아직 등록된 일정이 없어요',
  emptyHelper = '일차를 선택하거나 장소를 추가하면 일정이 여기에 보여요.',
  ...actions
}: ItineraryTimelineProps) {
  const [pathHeight, setPathHeight] = useState(0);
  if (!items.length)
    return (
      <View style={styles.empty}>
        <Clock color={theme.color.v3.muted} size={20} />
        <Text style={styles.name}>{emptyTitle}</Text>
        <Text style={styles.caption}>{emptyHelper}</Text>
      </View>
    );
  // `.path:before`: one dashed line from the first tile centre (33dp) to the last (32dp from the bottom).
  const dashCount = Math.max(0, Math.floor((pathHeight - PATH_TOP - PATH_BOTTOM + DASH_GAP) / (DASH + DASH_GAP)));
  return (
    <View onLayout={(event) => setPathHeight(event.nativeEvent.layout.height)} style={styles.path}>
      {items.length > 1 ? (
        <View pointerEvents="none" style={styles.pathLine}>
          {Array.from({ length: dashCount }, (_, index) => (
            <View key={index} style={styles.pathDash} />
          ))}
        </View>
      ) : null}
      {buildItinerarySegments(items).map(({ id, item }, index) => (
        <PlannerRow key={id} item={item} canStep={{ up: index > 0, down: index < items.length - 1 }} {...actions} />
      ))}
    </View>
  );
}

function PlannerRow({
  canStep,
  item,
  onPressItem,
  onLongPressItem,
  onPressLodgingBadge,
  getItemAccessibilityLabel,
  onItemNameRef,
  renderActions,
  renderSwipeAction,
  reorder,
  hideLegLabels,
  legLabels,
  swipeActionWidth,
}: Omit<ItineraryTimelineProps, 'items'> & {
  canStep: { up: boolean; down: boolean };
  item: ItineraryTimelineItem;
}) {
  const duration = item.startTime ? itineraryDurationLabel(item.startTime, item.endTime) : null;
  const done = item.status === 'done' || item.status === 'skipped';
  const swipeAction = renderSwipeAction?.(item);
  const time = item.startTime || '미정';
  const timeLabel = time === '미정' ? '시간 미정' : item.endTime ? `${time}–${item.endTime}` : time;
  const statusLabel = item.status === 'done' ? '완료' : item.status === 'skipped' ? '건너뜀' : null;
  const caption = [timeLabel, theme.placeType[item.type]?.label, duration, item.area, statusLabel]
    .filter(Boolean)
    .join('  ·  ');
  const dragging = reorder?.activeItemId === item.id;
  const row = (
    <View style={[styles.rowShell, dragging && styles.rowDragging]}>
      <CompactActionRow
        accessibilityLabel={getItemAccessibilityLabel?.(item)}
        accessibilityHint={onLongPressItem ? '길게 누르면 장소를 수정해요.' : undefined}
        onLongPress={onLongPressItem ? () => onLongPressItem(item) : undefined}
        onPress={onPressItem ? () => onPressItem(item) : undefined}
        pressedStyle={styles.pressed}
        style={styles.row}
      >
        <PlaceTypeIconTile type={item.type} />
        <View style={styles.body}>
          <Text
            numberOfLines={1}
            ref={(node) => onItemNameRef?.(item, node)}
            style={[styles.name, done && styles.done]}
          >
            {item.name}
          </Text>
          <Text numberOfLines={1} style={styles.caption}>
            {caption}
          </Text>
          {item.lodgingBadgeLabel ? (
            onPressLodgingBadge ? (
              <Text
                accessibilityLabel={`${item.name} 대표 숙소 관리`}
                accessibilityRole="button"
                onPress={() => onPressLodgingBadge(item)}
                style={styles.lodging}
              >
                {item.lodgingBadgeLabel}
              </Text>
            ) : (
              <Text style={styles.lodging}>{item.lodgingBadgeLabel}</Text>
            )
          ) : null}
          {item.note ? (
            <Text numberOfLines={2} style={styles.caption}>
              {item.note}
            </Text>
          ) : null}
          {item.legLabel ? <Text style={styles.caption}>{item.legLabel}</Text> : null}
          {renderActions?.(item)}
        </View>
      </CompactActionRow>
      {reorder ? <DragHandle canStep={canStep} dragging={dragging} item={item} reorder={reorder} /> : null}
    </View>
  );
  const interactiveRow = swipeAction ? (
    <SwipeActionRow actionWidth={swipeActionWidth} renderRightAction={() => swipeAction}>
      {row}
    </SwipeActionRow>
  ) : (
    row
  );
  const leg = legLabels?.get(item.id);
  return (
    <View onLayout={(event) => reorder?.onRowLayout(item, event.nativeEvent.layout.height)}>
      {interactiveRow}
      {leg ? (
        <Text
          accessible={!hideLegLabels}
          accessibilityElementsHidden={hideLegLabels}
          importantForAccessibility={hideLegLabels ? 'no-hide-descendants' : 'auto'}
          style={[styles.caption, styles.leg, hideLegLabels && styles.hiddenLeg]}
        >
          {leg}
        </Text>
      ) : null}
    </View>
  );
}

function DragHandle({
  canStep,
  dragging,
  item,
  reorder,
}: {
  canStep: { up: boolean; down: boolean };
  dragging: boolean;
  item: ItineraryTimelineItem;
  reorder: ItineraryTimelineReorder;
}) {
  const pan = Gesture.Pan()
    .activateAfterLongPress(ITINERARY_DRAG_LONG_PRESS_MS)
    .enabled(!reorder.disabled)
    .runOnJS(true)
    .onStart(() => reorder.onDragStart(item))
    .onUpdate((event) => reorder.onDragMove(item, event.translationY, event.absoluteY))
    // Always finalize so a cancelled drag restores the saved order instead of leaving a stale draft.
    .onFinalize((_event, success) => reorder.onDragEnd(item, success));

  const step = (delta: -1 | 1) => {
    if (reorder.disabled || (delta < 0 ? !canStep.up : !canStep.down)) return;
    reorder.onStep(item, delta);
  };
  const onAccessibilityAction = (event: AccessibilityActionEvent) => {
    const name = event.nativeEvent.actionName;
    if (name === 'increment' || name === 'moveUp') step(-1);
    if (name === 'decrement' || name === 'moveDown') step(1);
  };
  // Hardware keyboards (react-native-web / external keyboards) send ArrowUp/ArrowDown to the focused handle.
  const keyboardProps = {
    onKeyDown: (event: { nativeEvent: { key: string }; preventDefault?: () => void }) => {
      const delta = resolveHandleKeyDelta(event.nativeEvent.key);
      if (delta) {
        event.preventDefault?.();
        step(delta);
      }
    },
  };

  return (
    <GestureDetector gesture={pan}>
      <View
        accessible
        accessibilityActions={[
          { name: 'increment', label: directReorderCopy.moveUp },
          { name: 'decrement', label: directReorderCopy.moveDown },
          { name: 'moveUp', label: directReorderCopy.moveUp },
          { name: 'moveDown', label: directReorderCopy.moveDown },
        ]}
        accessibilityHint={directReorderCopy.handleHint}
        accessibilityLabel={`${item.name} 순서 손잡이`}
        accessibilityRole="adjustable"
        accessibilityState={{ disabled: reorder.disabled }}
        focusable={!reorder.disabled}
        onAccessibilityAction={onAccessibilityAction}
        style={[styles.handle, dragging && styles.handleActive, reorder.disabled && styles.handleDisabled]}
        {...keyboardProps}
      >
        <GripVertical
          color={dragging ? itineraryWalletColors.movingGrip : itineraryWalletColors.grip}
          size={24}
          strokeWidth={2.4}
        />
      </View>
    </GestureDetector>
  );
}

const PATH_TOP = 33;
const PATH_BOTTOM = 32;
const DASH = 4;
const DASH_GAP = 4;
const v3 = theme.color.v3;

const styles = StyleSheet.create({
  path: { position: 'relative' },
  // Tile centre: 42dp tile → 21dp, minus half the 2dp line.
  pathLine: { bottom: PATH_BOTTOM, gap: DASH_GAP, left: 20, position: 'absolute', top: PATH_TOP, width: 2 },
  pathDash: { backgroundColor: itineraryWalletColors.pathDash, borderRadius: 1, height: DASH, width: 2 },
  rowShell: { alignItems: 'center', borderRadius: 16, flexDirection: 'row' },
  // `.path .moving`: warm row lifted with a soft brown shadow while dragging.
  rowDragging: {
    backgroundColor: itineraryWalletColors.movingRow,
    elevation: 6,
    shadowColor: itineraryWalletColors.movingShadow,
    shadowOffset: { height: 6, width: 0 },
    shadowOpacity: 0.16,
    shadowRadius: 12,
    zIndex: 1,
  },
  row: {
    alignItems: 'center',
    backgroundColor: 'transparent',
    flex: 1,
    flexDirection: 'row',
    gap: 12,
    minHeight: 64,
    paddingVertical: 0,
  },
  body: { flex: 1, minWidth: 0 },
  name: {
    color: v3.ink,
    fontFamily: theme.font.family.bold,
    fontSize: 16,
    fontWeight: theme.font.weight.bold,
    lineHeight: 23,
  },
  caption: {
    color: v3.muted,
    fontFamily: theme.font.family.regular,
    fontSize: 14,
    fontVariant: ['tabular-nums'],
    lineHeight: 20,
    marginTop: 3,
  },
  hiddenLeg: { opacity: 0 },
  leg: { marginLeft: 54, marginBottom: 4 },
  done: { color: v3.muted },
  lodging: {
    alignSelf: 'flex-start',
    color: v3.accent,
    fontFamily: theme.font.family.bold,
    fontSize: 14,
    fontWeight: theme.font.weight.bold,
    lineHeight: 20,
    marginTop: 3,
  },
  pressed: { opacity: 0.72 },
  // `.grip`: 46x48 touch target at the row end; keeps the 44dp minimum.
  handle: { alignItems: 'center', borderRadius: 12, height: 48, justifyContent: 'center', width: 46 },
  handleActive: { backgroundColor: itineraryWalletColors.keyPressed },
  handleDisabled: { opacity: 0.4 },
  empty: { alignItems: 'center', gap: theme.space[2], padding: theme.space[6] },
});
