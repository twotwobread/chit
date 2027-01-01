import type { LegLoader } from '../trips/itinerary-leg';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Alert, findNodeHandle, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { ArrowRight, Plus, Trash2 } from 'lucide-react-native';

import { FilterChip, IconButton, InlineAction, PrimaryButton, SecondaryButton, theme } from '../design';
import {
  buildDayItineraryPlaceAccessibilityLabel,
  type DayItineraryRowViewModel,
  type DayItineraryViewModel,
} from '../trips/day-itinerary';
import { buildDayItineraryDetailMapPlace, buildDayItineraryDetailPanel } from '../trips/day-itinerary-detail-panel';
import { DAY_ITINERARY_EDIT_SHEET_KEYBOARD_MIN_CLEARANCE } from '../trips/day-itinerary-sheet-layout';
import {
  buildDayItineraryEditSubmitState,
  hasDayItineraryEditFormChanges,
  type DayItineraryEditFormValues,
} from '../trips/day-itinerary-edit';
import {
  type DayItineraryMapActionFeedback,
  type DayItineraryMapActionInput,
} from '../trips/day-itinerary-map-actions';
import {
  buildDayItineraryDirtyClosePrompt,
  resolveDayItinerarySheetCloseAction,
  resolveDayItinerarySheetMode,
  resolveDayItineraryTimelineItemPress,
} from '../trips/day-itinerary-sheet';
import {
  buildDayItineraryReorderDraft,
  buildDayItineraryReorderSubmitState,
  hasDayItineraryReorderChanges,
  moveDayItineraryReorderItem,
  type DayItineraryReorderDraftViewModel,
} from '../trips/reorder-itinerary';
import { resolveDayItineraryDragTargetIndex } from '../trips/reorder-itinerary-drag';
import {
  buildStepReorderDraft,
  directReorderCopy,
  reorderDraftItemIds,
  type DirectReorderState,
} from '../trips/direct-reorder';
import {
  ITINERARY_TAB_EMPTY_HELPER,
  ITINERARY_TAB_EMPTY_TITLE,
  buildItineraryTimelineItems,
} from '../trips/itinerary-tab';
import {
  buildDayLodgingPanel,
  runDayLodgingSearchRegisterAction,
  type DayLodgingPlaceOptionViewModel,
} from '../trips/lodging-place';
import { buildDayItinerarySharedUpdateBanner } from '../trips/shared-itinerary-updates';
import { localDateString } from '../trips/status';
import { focusAccessibilityNode } from './accessibility-focus';
import { BottomSheet } from './BottomSheet';
import { DayLodgingPanel } from './DayLodgingPanel';
import { EditPlacePanel } from './EditPlacePanel';
import { ReorderPlaceList } from './DayItineraryReorderList';
import { styles } from './DayItineraryEditorStyles';
import type {
  DayItineraryContentFocusRequest,
  DayItineraryLodgingPickerState,
  DayItineraryLodgingState,
  DayItineraryReorderState,
  EditPlacePanelState,
} from './DayItineraryEditorTypes';
import type { MoveState } from './DayItineraryEditorControllerTypes';
import { ItineraryTimeline, type ItineraryTimelineItem, type ItineraryTimelineReorder } from './ItineraryTimeline';
import { RouteMap } from './RouteMap';
import { V3Button, V3Card, v3ButtonColor } from './SecondaryScreenRows';
import { V3TextAction } from './V3Flat';
import { itineraryWalletColors } from '../design/itinerary-wallet-colors';

import type { TripDefaultTravelMode } from '@i-um/api-contract';
import { useItineraryLegLabels } from './useItineraryLegLabels';

export function DayItineraryContent({
  legLoader,
  tripId,
  day,
  travelMode = 'transit',
  addPlaceDisabled,
  onAddPlace,
  renderScrollBody,
  canMovePlaces,
  directReorderState,
  footerContent,
  onCommitDirectReorder,
  onRetryDirectReorder,
  onUndoDirectReorder,
  editState,
  focusRequest,
  getReorderScrollOffsetY,
  lodgingPickerState,
  lodgingState,
  onFocusRequestHandled,
  onCancelLodgingPicker,
  onClearCurrentLodging,
  onCopyAddress,
  onDeletePlace,
  onCancelEdit,
  onEditPlace,
  onMovePlace,
  onExitReorderMode,
  onMoveReorderItem,
  onOpenLodgingSearchRegister,
  onDirections,
  onClearMapFeedback,
  onReorderDragActiveChange,
  onReorderDragMove,
  onSaveReorder,
  onSelectLodgingPlace,
  onSubmitEdit,
  onUpdateEditValues,
  mapActionFeedback,
  moveFeedback,
  moveState,
  onReloadSharedUpdate,
  onCancelMove,
  onSelectMoveTarget,
  reorderFeedback,
  reorderState,
  sharedUpdateBanner,
  sharedUpdateReloadDisabled,
  viewModel,
}: {
  legLoader: LegLoader;
  tripId?: string;
  day?: string;
  travelMode?: TripDefaultTravelMode;
  addPlaceDisabled: boolean;
  onAddPlace: () => void;
  renderScrollBody: (body: ReactNode) => ReactNode;
  canMovePlaces: boolean;
  directReorderState: DirectReorderState;
  /** Rows rendered in the lodging card below the timeline (e.g. default travel mode). */
  footerContent?: ReactNode;
  onCommitDirectReorder: (draft: DayItineraryReorderDraftViewModel) => void;
  onRetryDirectReorder: () => void;
  onUndoDirectReorder: () => void;
  editState: { status: 'idle' } | EditPlacePanelState;
  focusRequest: DayItineraryContentFocusRequest | null;
  getReorderScrollOffsetY: () => number;
  lodgingPickerState: DayItineraryLodgingPickerState;
  lodgingState: DayItineraryLodgingState;
  onFocusRequestHandled: () => void;
  onCancelLodgingPicker: () => void;
  onClearCurrentLodging: () => void;
  onCopyAddress: (input: DayItineraryMapActionInput) => void;
  onDeletePlace: (item: DayItineraryRowViewModel, originFocusTarget?: number | null) => void;
  onCancelEdit: () => void;
  onEditPlace: (item: DayItineraryRowViewModel) => void;
  onMovePlace: (item: DayItineraryRowViewModel) => void;
  onExitReorderMode: () => void;
  onMoveReorderItem: (fromIndex: number, toIndex: number) => void;
  onOpenLodgingSearchRegister: () => void;
  onDirections: (item: DayItineraryRowViewModel) => void;
  onClearMapFeedback: () => void;
  onReorderDragActiveChange: (isActive: boolean) => void;
  onReorderDragMove: (pointerY: number) => void;
  onSaveReorder: () => void;
  onSelectLodgingPlace: (option: DayLodgingPlaceOptionViewModel) => void;
  onSubmitEdit: () => void;
  onUpdateEditValues: (values: DayItineraryEditFormValues) => void;
  mapActionFeedback: DayItineraryMapActionFeedback | null;
  moveFeedback: string | null;
  moveState: MoveState;
  onReloadSharedUpdate: () => void;
  onCancelMove: () => void;
  onSelectMoveTarget: (targetTripDayId: string) => void;
  reorderFeedback: string | null;
  reorderState: DayItineraryReorderState;
  sharedUpdateBanner: ReturnType<typeof buildDayItinerarySharedUpdateBanner>;
  sharedUpdateReloadDisabled: boolean;
  viewModel: DayItineraryViewModel;
}) {
  const isReorderMode = reorderState.status === 'editing' || reorderState.status === 'saving';
  const isMoveActive = moveState.status !== 'idle';
  const reorderSubmitState = isReorderMode
    ? buildDayItineraryReorderSubmitState(reorderState.status === 'saving', reorderState.draft)
    : null;
  const [isLodgingSheetVisible, setIsLodgingSheetVisible] = useState(false);
  const [isLodgingSummaryHighlighted, setIsLodgingSummaryHighlighted] = useState(false);
  const emptyStateRef = useRef<View>(null);
  const lodgingSummaryRef = useRef<View>(null);
  const rowRefs = useRef<Record<string, Text | null>>({});
  const deleteTriggerRefs = useRef<Record<string, View | null>>({});
  const [selectedDetailItemId, setSelectedDetailItemId] = useState<string | null>(null);
  const [dragDraft, setDragDraft] = useState<DayItineraryReorderDraftViewModel | null>(null);
  const dragRef = useRef<{
    itemId: string;
    currentIndex: number;
    startIndex: number;
    startScrollOffsetY: number;
    rowHeights: number[];
    draft: DayItineraryReorderDraftViewModel;
  } | null>(null);
  const rowHeightsRef = useRef<Record<string, number>>({});
  const serverTimelineItems = buildItineraryTimelineItems(viewModel);
  // While dragging or saving, show the pending order; the server order returns automatically if saving fails.
  const pendingOrderIds = dragDraft
    ? reorderDraftItemIds(dragDraft)
    : directReorderState.status === 'saving'
      ? reorderDraftItemIds(directReorderState.draft)
      : null;
  const timelineItems = pendingOrderIds
    ? orderTimelineItems(serverTimelineItems, pendingOrderIds)
    : serverTimelineItems;
  const legLabels = useItineraryLegLabels(
    legLoader,
    tripId,
    day,
    travelMode,
    viewModel,
    isReorderMode || !!pendingOrderIds,
  );
  const isToday = viewModel.formattedDate === localDateString().replace(/-/g, '.');
  const addPlaceButton = isReorderMode ? null : (
    <V3Button
      accessibilityLabel="일정에 장소 추가"
      disabled={addPlaceDisabled}
      icon={<Plus color={v3ButtonColor('pale')} size={19} strokeWidth={2.4} />}
      label="장소 추가"
      onPress={onAddPlace}
      tone="pale"
    />
  );
  const canDirectReorder =
    viewModel.status === 'success' &&
    viewModel.items.length > 1 &&
    !isReorderMode &&
    !isMoveActive &&
    editState.status === 'idle' &&
    directReorderState.status !== 'saving';
  const itineraryItemsById = new Map(
    viewModel.status === 'success' ? viewModel.items.map((item) => [item.id, item] as const) : [],
  );
  const selectedDetailItem = selectedDetailItemId ? (itineraryItemsById.get(selectedDetailItemId) ?? null) : null;
  const sheetMode = resolveDayItinerarySheetMode({
    selectedDetailItemId,
    editStatus: editState.status,
  });
  // Notices only take part in the 6dp card rhythm when there is something to say.
  const hasNotices = Boolean(
    sharedUpdateBanner ||
    (mapActionFeedback && sheetMode.kind === 'closed') ||
    lodgingState.status === 'error' ||
    moveFeedback ||
    reorderFeedback ||
    isReorderMode,
  );

  useEffect(() => {
    if (!focusRequest) {
      return;
    }

    const focusFallback = () => {
      if (viewModel.status === 'success') {
        for (const item of viewModel.items) {
          if (focusAccessibilityNode(rowRefs.current[item.id])) {
            return;
          }
        }
      }
      focusAccessibilityNode(emptyStateRef.current);
    };

    if (focusRequest.target.kind === 'deleteTrigger') {
      if (!focusAccessibilityNode(deleteTriggerRefs.current[focusRequest.target.itemId])) {
        focusAccessibilityNode(rowRefs.current[focusRequest.target.itemId]);
      }
      onFocusRequestHandled();
      return;
    }

    if (focusRequest.target.kind === 'placeRow') {
      if (!focusAccessibilityNode(rowRefs.current[focusRequest.target.itemId])) {
        focusFallback();
      }
      onFocusRequestHandled();
      return;
    }

    if (focusRequest.target.kind === 'emptyState') {
      if (!focusAccessibilityNode(emptyStateRef.current)) {
        focusFallback();
      }
      onFocusRequestHandled();
      return;
    }

    if (focusRequest.target.kind === 'lodgingPanel') {
      setIsLodgingSummaryHighlighted(true);
      if (!focusAccessibilityNode(lodgingSummaryRef.current)) {
        focusFallback();
      }
      onFocusRequestHandled();
      return;
    }

    focusFallback();
    onFocusRequestHandled();
  }, [focusRequest, onFocusRequestHandled, viewModel]);

  useEffect(() => {
    if (!isLodgingSummaryHighlighted) {
      return;
    }
    const highlightTimeout = setTimeout(() => setIsLodgingSummaryHighlighted(false), 1800);
    return () => clearTimeout(highlightTimeout);
  }, [isLodgingSummaryHighlighted]);

  const resolveTimelineItem = (timelineItem: ItineraryTimelineItem): DayItineraryRowViewModel | null =>
    itineraryItemsById.get(timelineItem.id) ?? null;

  const closeDetailSheet = () => setSelectedDetailItemId(null);

  const discardActiveSheetChanges = () => {
    if (editState.status !== 'idle') {
      onCancelEdit();
      return;
    }
    setSelectedDetailItemId(null);
  };

  const closeActiveSheet = () => {
    const closeAction = resolveDayItinerarySheetCloseAction({
      editStatus: editState.status,
      hasEditChanges:
        editState.status === 'idle' ? false : hasDayItineraryEditFormChanges(editState.original, editState.values),
    });

    if (closeAction.kind === 'blocked') {
      return;
    }
    if (closeAction.kind === 'promptSave') {
      const prompt = buildDayItineraryDirtyClosePrompt();
      Alert.alert(
        prompt.title,
        undefined,
        prompt.buttons.map((button) => {
          if (button.role === 'cancel') {
            return { text: button.label, style: button.style };
          }
          if (button.role === 'discard') {
            return { text: button.label, style: button.style, onPress: discardActiveSheetChanges };
          }
          return { text: button.label, onPress: onSubmitEdit };
        }),
      );
      return;
    }
    discardActiveSheetChanges();
  };

  const handlePressTimelineItem = (timelineItem: ItineraryTimelineItem) => {
    const item = resolveTimelineItem(timelineItem);
    const action = resolveDayItineraryTimelineItemPress({
      editStatus: editState.status,
      itemId: item?.id ?? null,
    });

    if (action.kind === 'openDetail') {
      onClearMapFeedback();
      setSelectedDetailItemId(action.itemId);
    }
  };

  const handleEditFromDetail = (item: DayItineraryRowViewModel) => {
    onEditPlace(item);
  };

  const renderTimelineSwipeAction = (timelineItem: ItineraryTimelineItem) => {
    const item = resolveTimelineItem(timelineItem);
    if (!item) {
      return null;
    }

    return (
      <View style={styles.swipeActionGroup}>
        {canMovePlaces ? (
          <IconButton
            accessibilityLabel={`${item.placeName} 다른 Day로 이동`}
            disabled={isMoveActive || isReorderMode || editState.status !== 'idle'}
            onPress={() => {
              closeDetailSheet();
              onMovePlace(item);
            }}
            style={styles.swipeMoveIconButton}
          >
            <ArrowRight color={theme.color.uiAccent} size={20} strokeWidth={2.4} />
          </IconButton>
        ) : null}
        <View
          ref={(node) => {
            deleteTriggerRefs.current[item.id] = node;
          }}
        >
          <IconButton
            accessibilityLabel={`${item.placeName} 삭제`}
            disabled={isMoveActive || isReorderMode || editState.status !== 'idle'}
            onPress={() => {
              closeDetailSheet();
              onDeletePlace(item, findNodeHandle(deleteTriggerRefs.current[item.id]));
            }}
            style={styles.swipeDeleteIconButton}
          >
            <Trash2 color={theme.color.onPrimary} size={20} strokeWidth={2.4} />
          </IconButton>
        </View>
      </View>
    );
  };

  const finishDrag = (committed: boolean) => {
    const session = dragRef.current;
    if (!session) {
      return;
    }
    dragRef.current = null;
    setDragDraft(null);
    onReorderDragActiveChange(false);
    if (committed && hasDayItineraryReorderChanges(session.draft)) {
      onCommitDirectReorder(session.draft);
    }
  };

  const timelineReorder: ItineraryTimelineReorder | undefined =
    viewModel.status === 'success' && viewModel.items.length > 1 && !isReorderMode
      ? {
          activeItemId: dragDraft ? (dragRef.current?.itemId ?? null) : null,
          disabled: !canDirectReorder,
          onDragStart: (timelineItem) => {
            const draft = canDirectReorder ? buildDayItineraryReorderDraft(viewModel) : null;
            const startIndex = draft?.items.findIndex((item) => item.id === timelineItem.id) ?? -1;
            if (!draft || startIndex < 0) {
              return;
            }
            dragRef.current = {
              itemId: timelineItem.id,
              currentIndex: startIndex,
              startIndex,
              startScrollOffsetY: getReorderScrollOffsetY(),
              rowHeights: draft.items.map((item) => rowHeightsRef.current[item.id] ?? theme.layout.controlH),
              draft,
            };
            setDragDraft(draft);
            onReorderDragActiveChange(true);
          },
          onDragMove: (timelineItem, translationY, absoluteY) => {
            const session = dragRef.current;
            if (!session || session.itemId !== timelineItem.id) {
              return;
            }
            onReorderDragMove(absoluteY);
            const targetIndex = resolveDayItineraryDragTargetIndex({
              startIndex: session.startIndex,
              dragOffsetY: translationY + getReorderScrollOffsetY() - session.startScrollOffsetY,
              rowHeights: session.rowHeights,
              fallbackRowHeight: theme.layout.controlH,
            });
            if (targetIndex === session.currentIndex) {
              return;
            }
            session.draft = moveDayItineraryReorderItem(session.draft, session.currentIndex, targetIndex);
            session.currentIndex = targetIndex;
            setDragDraft(session.draft);
          },
          onDragEnd: (_timelineItem, committed) => finishDrag(committed),
          onRowLayout: (timelineItem, height) => {
            rowHeightsRef.current[timelineItem.id] = height;
          },
          onStep: (timelineItem, delta) => {
            const draft = canDirectReorder ? buildStepReorderDraft(viewModel, timelineItem.id, delta) : null;
            if (draft) {
              onCommitDirectReorder(draft);
            }
          },
        }
      : undefined;

  const openLodgingSheet = () => {
    setIsLodgingSummaryHighlighted(false);
    setIsLodgingSheetVisible(true);
  };
  const closeLodgingSheet = () => setIsLodgingSheetVisible(false);
  const copyCurrentLodgingAddress = () => {
    if (!viewModel.lodgingPlace) {
      return;
    }
    onCopyAddress({ placeName: viewModel.lodgingPlace.name, address: viewModel.lodgingPlace.address });
  };
  const openLodgingSearchRegisterFromSheet = () =>
    runDayLodgingSearchRegisterAction({
      closeSheet: closeLodgingSheet,
      openSearchRegister: onOpenLodgingSearchRegister,
    });

  return (
    <View style={[styles.planner, v3Styles.planner]}>
      <View style={[styles.placeListHeader, v3Styles.listHeader]}>
        <View style={styles.plannerTitle}>
          <Text accessibilityRole="header" style={v3Styles.sectionTitle}>
            {isReorderMode ? '순서 변경' : isToday ? '오늘의 일정' : '이날의 일정'}
          </Text>
        </View>
        {isReorderMode ? (
          <View style={styles.placeListHeaderActions}>
            <InlineAction
              disabled={reorderState.status === 'saving'}
              label="취소"
              onPress={onExitReorderMode}
              style={styles.headerActionButton}
            />
            <InlineAction
              disabled={reorderSubmitState?.disabled ?? true}
              label={reorderSubmitState?.label ?? '저장'}
              leading={
                reorderState.status === 'saving' ? (
                  <ActivityIndicator color={theme.color.onActionPrimary} size="small" />
                ) : undefined
              }
              onPress={onSaveReorder}
              style={styles.headerActionButton}
              tone="primary"
            />
          </View>
        ) : null}
      </View>

      {renderScrollBody(
        <>
          {viewModel.status === 'empty' ? (
            <>
              <View
                style={styles.emptyBody}
                ref={emptyStateRef}
                accessible
                accessibilityLabel={`${ITINERARY_TAB_EMPTY_TITLE}. ${ITINERARY_TAB_EMPTY_HELPER}`}
              >
                <ItineraryTimeline
                  emptyHelper={ITINERARY_TAB_EMPTY_HELPER}
                  emptyTitle={ITINERARY_TAB_EMPTY_TITLE}
                  items={timelineItems}
                />
              </View>
              {addPlaceButton}
            </>
          ) : isReorderMode ? (
            <ReorderPlaceList
              draft={reorderState.draft}
              getScrollOffsetY={getReorderScrollOffsetY}
              isDisabled={reorderState.status === 'saving'}
              onDragActiveChange={onReorderDragActiveChange}
              onDragMove={onReorderDragMove}
              onMoveItem={onMoveReorderItem}
            />
          ) : (
            <V3Card style={v3Styles.pathCard}>
              <ItineraryTimeline
                legLabels={legLabels}
                hideLegLabels={!!pendingOrderIds}
                getItemAccessibilityLabel={(timelineItem) => {
                  const item = itineraryItemsById.get(timelineItem.id);
                  return item ? buildDayItineraryPlaceAccessibilityLabel(item) : timelineItem.name;
                }}
                items={timelineItems}
                onItemNameRef={(timelineItem, node) => {
                  rowRefs.current[timelineItem.id] = node;
                }}
                onLongPressItem={
                  !isMoveActive && editState.status === 'idle' && !dragDraft
                    ? (timelineItem) => {
                        const item = resolveTimelineItem(timelineItem);
                        if (item) onEditPlace(item);
                      }
                    : undefined
                }
                onPressItem={handlePressTimelineItem}
                onPressLodgingBadge={openLodgingSheet}
                renderSwipeAction={renderTimelineSwipeAction}
                reorder={timelineReorder}
                swipeActionWidth={canMovePlaces ? 116 : undefined}
              />
              {addPlaceButton}
            </V3Card>
          )}

          <DirectReorderNotice onRetry={onRetryDirectReorder} onUndo={onUndoDirectReorder} state={directReorderState} />

          {/* Mock 01: lodging and the default travel mode share one borderless card. */}
          <V3Card style={v3Styles.pathCard}>
            <DayLodgingPanel
              highlighted={isLodgingSummaryHighlighted}
              isSheetVisible={isLodgingSheetVisible}
              lodgingState={lodgingState}
              onCancelPicker={onCancelLodgingPicker}
              onClear={onClearCurrentLodging}
              onCloseSheet={closeLodgingSheet}
              onCopyAddress={copyCurrentLodgingAddress}
              onOpenSearchRegister={openLodgingSearchRegisterFromSheet}
              onOpenSheet={openLodgingSheet}
              onSummaryRef={(node) => {
                lodgingSummaryRef.current = node;
              }}
              onSelectPlace={onSelectLodgingPlace}
              pickerState={lodgingPickerState}
              title={isToday ? '오늘의 숙소' : '이날의 숙소'}
              viewModel={buildDayLodgingPanel(viewModel.lodgingPlace)}
            />
            {footerContent}
          </V3Card>
          {hasNotices ? (
            <View style={styles.actionGroup}>
              {sharedUpdateBanner ? (
                <View style={styles.sharedUpdateNotice}>
                  <Text style={styles.message}>{sharedUpdateBanner.message}</Text>
                  <InlineAction
                    disabled={sharedUpdateReloadDisabled}
                    label={sharedUpdateBanner.actionLabel}
                    onPress={onReloadSharedUpdate}
                  />
                </View>
              ) : null}

              {mapActionFeedback && sheetMode.kind === 'closed' ? (
                <View style={mapActionFeedback.kind === 'error' ? styles.errorBox : styles.reorderNotice}>
                  <Text style={styles.message}>{mapActionFeedback.message}</Text>
                </View>
              ) : null}

              {lodgingState.status === 'error' ? (
                <View style={styles.errorBox}>
                  <Text style={styles.errorTitle}>{lodgingState.error.title}</Text>
                  <Text style={styles.message}>{lodgingState.error.helper}</Text>
                </View>
              ) : null}

              {moveFeedback ? (
                <View style={styles.reorderNotice}>
                  <Text style={styles.message}>{moveFeedback}</Text>
                </View>
              ) : null}

              {reorderFeedback ? (
                <View style={styles.reorderNotice}>
                  <Text style={styles.message}>{reorderFeedback}</Text>
                </View>
              ) : null}

              {isReorderMode ? (
                <>
                  <View style={styles.reorderNotice}>
                    <Text style={styles.message}>{reorderState.draft.helper}</Text>
                  </View>
                  {reorderState.error ? (
                    <View style={styles.errorBox}>
                      <Text style={styles.errorTitle}>{reorderState.error.title}</Text>
                      <Text style={styles.message}>{reorderState.error.helper}</Text>
                    </View>
                  ) : null}
                </>
              ) : null}
            </View>
          ) : null}
        </>,
      )}
      <DayItineraryMoveTargetSheet moveState={moveState} onCancel={onCancelMove} onSelectTarget={onSelectMoveTarget} />

      <DayItineraryItemSheet
        editState={editState}
        item={selectedDetailItem}
        mapActionFeedback={mapActionFeedback}
        onCancelEdit={onCancelEdit}
        onClose={closeActiveSheet}
        onCopyAddress={onCopyAddress}
        onEdit={handleEditFromDetail}
        onDirections={onDirections}
        onSubmitEdit={onSubmitEdit}
        onUpdateEditValues={onUpdateEditValues}
        sheetMode={sheetMode}
      />
    </View>
  );
}

function DayItineraryMoveTargetSheet({
  moveState,
  onCancel,
  onSelectTarget,
}: {
  moveState: MoveState;
  onCancel: () => void;
  onSelectTarget: (targetTripDayId: string) => void;
}) {
  if (moveState.status === 'idle') {
    return null;
  }

  const isSaving = moveState.status === 'saving';

  return (
    <BottomSheet onClose={isSaving ? () => {} : onCancel} scrollable visible>
      <View style={styles.detailSheetBody}>
        <View style={styles.detailSheetHeader}>
          <Text style={styles.detailSheetTitle}>어느 Day로 이동할까요?</Text>
          <Text style={styles.detailSheetMeta}>{moveState.item.placeName} 일정을 선택한 Day 마지막으로 이동해요.</Text>
        </View>
        <View style={styles.chipList}>
          {moveState.targetOptions.map((option) => (
            <FilterChip
              accessibilityLabel={`${option.dayLabel} ${option.formattedDate}로 이동`}
              disabled={isSaving}
              key={option.tripDayId}
              label={option.dayLabel}
              onPress={() => onSelectTarget(option.tripDayId)}
              statusLabel={option.formattedDate}
              style={styles.moveTargetChip}
            />
          ))}
        </View>
        {moveState.status === 'pickingTarget' && moveState.error ? (
          <View style={styles.errorBox}>
            <Text style={styles.errorTitle}>{moveState.error.title}</Text>
            <Text style={styles.message}>{moveState.error.helper}</Text>
          </View>
        ) : null}
        <View style={styles.sheetActionRow}>
          <SecondaryButton disabled={isSaving} label="취소" onPress={onCancel} style={styles.sheetActionButton} />
          {isSaving ? (
            <PrimaryButton disabled label="이동 중..." loading onPress={() => {}} style={styles.sheetActionButton} />
          ) : null}
        </View>
      </View>
    </BottomSheet>
  );
}

function DayItineraryItemSheet({
  editState,
  item,
  mapActionFeedback,
  onCancelEdit,
  onClose,
  onCopyAddress,
  onEdit,
  onDirections,
  onSubmitEdit,
  onUpdateEditValues,
  sheetMode,
}: {
  editState: { status: 'idle' } | EditPlacePanelState;
  item: DayItineraryRowViewModel | null;
  mapActionFeedback: DayItineraryMapActionFeedback | null;
  onCancelEdit: () => void;
  onClose: () => void;
  onCopyAddress: (input: DayItineraryMapActionInput) => void;
  onEdit: (item: DayItineraryRowViewModel) => void;
  onDirections: (item: DayItineraryRowViewModel) => void;
  onSubmitEdit: () => void;
  onUpdateEditValues: (values: DayItineraryEditFormValues) => void;
  sheetMode: ReturnType<typeof resolveDayItinerarySheetMode>;
}) {
  const [mapVisible, setMapVisible] = useState(false);
  useEffect(() => setMapVisible(false), [item?.id]);

  if (sheetMode.kind === 'closed') {
    return null;
  }

  if (sheetMode.kind === 'editPlace') {
    if (editState.status === 'idle') {
      return null;
    }

    const isSaving = editState.status === 'saving';
    const submitView = buildDayItineraryEditSubmitState(isSaving);

    return (
      <BottomSheet
        footer={
          <>
            <V3Button
              disabled={submitView.disabled}
              label={isSaving ? submitView.label : '저장하기'}
              loading={isSaving}
              loadingLabel={submitView.label}
              onPress={onSubmitEdit}
              style={v3Styles.sheetButton}
            />
            <V3Button
              disabled={isSaving}
              label="취소"
              onPress={onCancelEdit}
              style={v3Styles.sheetButton}
              tone="plain"
            />
          </>
        }
        flat
        footerActionCount={2}
        footerKeyboardMinClearance={DAY_ITINERARY_EDIT_SHEET_KEYBOARD_MIN_CLEARANCE}
        onClose={onClose}
        scrollable
        showCloseButton={false}
        visible
      >
        <EditPlacePanel
          editState={editState}
          onCancel={onCancelEdit}
          onSubmit={onSubmitEdit}
          onUpdateValues={onUpdateEditValues}
          showActions={false}
          variant="sheet"
        />
      </BottomSheet>
    );
  }

  if (!item) {
    return null;
  }

  const panel = buildDayItineraryDetailPanel(item);
  const mapPlace = buildDayItineraryDetailMapPlace(item);

  return (
    <BottomSheet
      onClose={mapVisible ? () => setMapVisible(false) : onClose}
      presentation={mapVisible ? 'map' : !mapPlace && !panel.memo ? 'shortDetail' : 'detail'}
      scrollable={!mapVisible}
      visible
      showCloseButton={!mapVisible}
      footer={!mapVisible ? <PrimaryButton label="여기로 길찾기" onPress={() => onDirections(item)} /> : undefined}
    >
      {mapVisible && mapPlace ? (
        <>
          <InlineAction label="‹ 일정 상세" onPress={() => setMapVisible(false)} />
          <Text style={styles.detailSheetTitle}>{panel.title}</Text>
          <RouteMap places={[mapPlace]} polylines={[]} selectedPlaceId={mapPlace.id} style={styles.expandedDetailMap} />
        </>
      ) : (
        <View style={styles.detailReadBody}>
          <View style={styles.detailTopRow}>
            <Text style={styles.detailSheetMeta}>일정 상세</Text>
            <InlineAction
              label="수정"
              accessibilityLabel={panel.actions.edit.accessibilityLabel}
              onPress={() => onEdit(item)}
            />
          </View>
          <Text style={styles.detailSheetTitle}>{panel.title}</Text>
          <Text style={styles.detailSheetMeta}>
            {[panel.detailLabel || '시간 미정', panel.categoryLabel, item.isLodging && '대표 숙소']
              .filter(Boolean)
              .join(' · ')}
          </Text>
          {mapPlace ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${panel.title} 칫 지도에서 확대`}
              onPress={() => setMapVisible(true)}
              style={styles.mapPreview}
            >
              <View pointerEvents="none" importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
                <RouteMap
                  key={mapPlace.id}
                  places={[mapPlace]}
                  polylines={[]}
                  selectedPlaceId={mapPlace.id}
                  style={styles.detailMap}
                />
              </View>
              <Text style={styles.expandMapLabel}>지도 확대</Text>
            </Pressable>
          ) : null}
          {panel.actions.copyAddress ? (
            <View style={styles.addressRow}>
              <Text style={styles.addressValue}>{panel.address}</Text>
              <InlineAction
                label="복사"
                accessibilityLabel={panel.actions.copyAddress.accessibilityLabel}
                onPress={() => onCopyAddress(item)}
              />
            </View>
          ) : null}
          <InlineAction
            label={`${panel.actions.openMap.label} ↗`}
            accessibilityLabel={panel.actions.openMap.accessibilityLabel}
            trailing={<Text style={styles.detailSheetMeta}>리뷰·사진 확인</Text>}
            onPress={() => {
              void Linking.openURL(panel.actions.openMap.url).catch(() =>
                Alert.alert('Google 지도를 열 수 없어요.', '잠시 후 다시 시도해 주세요.'),
              );
            }}
          />
          {panel.memo ? (
            <View style={styles.detailAddressBox}>
              <Text style={styles.label}>우리 메모</Text>
              <Text style={styles.detailAddressText}>{panel.memo}</Text>
            </View>
          ) : null}

          {mapActionFeedback ? (
            <View style={mapActionFeedback.kind === 'error' ? styles.errorBox : styles.inlineSuccessNotice}>
              <Text style={styles.message}>{mapActionFeedback.message}</Text>
            </View>
          ) : null}
        </View>
      )}
    </BottomSheet>
  );
}

function orderTimelineItems(items: ItineraryTimelineItem[], orderIds: string[]): ItineraryTimelineItem[] {
  const byId = new Map(items.map((item) => [item.id, item]));
  const ordered = orderIds.flatMap((id, index) => {
    const item = byId.get(id);
    return item ? [{ ...item, order: index + 1 }] : [];
  });
  return ordered.length === items.length ? ordered : items;
}

function DirectReorderNotice({
  onRetry,
  onUndo,
  state,
}: {
  onRetry: () => void;
  onUndo: () => void;
  state: DirectReorderState;
}) {
  if (state.status === 'idle') {
    return null;
  }
  if (state.status === 'saving') {
    return (
      <View accessibilityLiveRegion="polite" style={v3Styles.noticeRow}>
        <ActivityIndicator color={theme.color.v3.accent} size="small" />
        <Text style={v3Styles.noticeText}>{directReorderCopy.saving}</Text>
      </View>
    );
  }
  const failed = state.status === 'failed';
  const action = failed
    ? { label: directReorderCopy.retry, onPress: onRetry }
    : state.previousIds
      ? { label: directReorderCopy.undo, onPress: onUndo }
      : null;
  // `#undo`: plain text under the path card, no box.
  return (
    <View accessibilityLiveRegion="polite" style={v3Styles.noticeRow}>
      <Text style={[v3Styles.noticeText, failed ? v3Styles.noticeFailed : null]}>{state.message}</Text>
      {action ? <V3TextAction label={action.label} onPress={action.onPress} textStyle={v3Styles.noticeAction} /> : null}
    </View>
  );
}

const v3Styles = StyleSheet.create({
  // Mock 12: flat sheet buttons sit 10dp apart (footer gap), without V3Button's own 8dp margins.
  sheetButton: { marginVertical: 0 },
  listHeader: { borderBottomWidth: 0, marginBottom: 8, minHeight: 0, paddingHorizontal: 2, paddingVertical: 0 },
  noticeAction: {
    color: itineraryWalletColors.undo,
    fontFamily: theme.font.family.bold,
    fontWeight: theme.font.weight.bold,
  },
  noticeFailed: { color: theme.color.v3.accent },
  noticeRow: { alignItems: 'center', flexDirection: 'row', gap: 8, justifyContent: 'center', minHeight: 44 },
  noticeText: { color: theme.color.v3.muted, fontFamily: theme.font.family.regular, fontSize: 14, lineHeight: 20 },
  // `.inside:has(.path) section`: 3dp vertical padding, 6dp between the two cards.
  pathCard: { paddingVertical: 3 },
  // v3 places each section on the cream background instead of one bordered planner sheet.
  planner: { backgroundColor: 'transparent', borderRadius: 0, borderWidth: 0, overflow: 'visible' },
  // `h2` in Jua 19 (mock 01 "오늘의 일정"): 8dp above the path card.
  sectionTitle: { color: theme.color.v3.ink, fontFamily: theme.font.family.display, fontSize: 19, lineHeight: 24 },
});
