import type { LegLoader } from '../trips/itinerary-leg';
import { useRef, useState, type ReactNode } from 'react';

import type { TripDay, TripDefaultTravelMode, TripDestination } from '@i-um/api-contract';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { Bus, ChevronDown, ChevronRight } from 'lucide-react-native';

import { ScreenBackground, theme } from '../design';
import { DayItineraryContent, DeletePlaceConfirmationModal } from './DayItineraryEditorParts';
import { KeyboardAwareFormScrollView } from './KeyboardAwareFormScrollView';
import { styles } from './DayItineraryEditorStyles';
import { buildTripDefaultTravelModeSelectorViewModel } from '../trips/travel-mode';
import { useDayItineraryEditorController } from './useDayItineraryEditorController';
import { IconTile, iconTileColor, V3_ICON_SIZE } from './SecondaryScreenRows';

export type DayItineraryEditorProps = {
  legLoader: LegLoader;
  tripId?: string;
  date?: string;
  initialAction?: string;
  showHeader?: boolean;
  headerContent?: ReactNode;
  /** Rendered at the end of the scrolling planner, below the lodging and travel mode rows. */
  footerContent?: ReactNode;
  tripDays?: TripDay[];
  tripDestinations?: TripDestination[];
  defaultTravelMode?: TripDefaultTravelMode;
  onDefaultTravelModeChange?: (mode: TripDefaultTravelMode) => void | Promise<void>;
  onRequestDayChange?: (dayId: string) => void;
};

export function DayItineraryEditor({
  legLoader,
  tripId,
  date,
  initialAction,
  showHeader = true,
  headerContent,
  footerContent,
  tripDays = [],
  tripDestinations = [],
  defaultTravelMode,
  onDefaultTravelModeChange,
  onRequestDayChange,
}: DayItineraryEditorProps) {
  const {
    addPlace,
    backToItinerary,
    beginDelete,
    beginEdit,
    beginMove,
    cancelDelete,
    cancelEdit,
    cancelLodgingPicker,
    cancelMove,
    cancelReorder,
    clearContentFocusRequest,
    commitDirectReorder,
    contentFocusRequest,
    copyPlaceAddress,
    deleteState,
    directReorderState,
    editState,
    getReorderScrollOffsetY,
    goToLogin,
    isDeleteModalVisible,
    isReorderDragging,
    load,
    lodgingPickerState,
    lodgingState,
    mapActionFeedback,
    moveFeedback,
    moveState,
    moveReorderItem,
    openLodgingSearchRegister,
    openDirections,
    clearMapActionFeedback,
    reorderFeedback,
    reorderState,
    requestReorderAutoScroll,
    requestSharedUpdateReload,
    retryDirectReorder,
    scrollViewRef,
    setReorderDragActive,
    sharedUpdateBanner,
    sharedUpdateReloadDisabled,
    state,
    submitClearCurrentLodging,
    submitDelete,
    submitEdit,
    submitMoveToDay,
    submitReorder,
    submitSelectLodgingPlace,
    undoDirectReorder,
    updateEditValues,
    updateScrollContentSize,
    updateScrollLayout,
    updateScrollOffset,
  } = useDayItineraryEditorController({ tripId, date, initialAction, tripDays, tripDestinations, onRequestDayChange });
  const [travelModeSaving, setTravelModeSaving] = useState(false);
  const [travelModeFeedback, setTravelModeFeedback] = useState<string | null>(null);
  const viewportRef = useRef<View>(null);
  const viewportTop = useRef(0);
  const measureViewport = () =>
    viewportRef.current?.measureInWindow((_x, y) => {
      viewportTop.current = y;
    });
  const canMovePlaces = Boolean(date && tripDays.some((day) => day.id !== date));
  // The add action lives inline under the timeline (v3), so nothing floats over the lodging or footer rows.
  const addPlaceBlocked =
    isDeleteModalVisible ||
    editState.status !== 'idle' ||
    reorderState.status !== 'idle' ||
    moveState.status !== 'idle';

  return (
    <ScreenBackground style={styles.root}>
      <View
        style={styles.page}
        accessibilityElementsHidden={isDeleteModalVisible}
        importantForAccessibility={isDeleteModalVisible ? 'no-hide-descendants' : 'auto'}
      >
        {headerContent ? <View style={styles.headerContent}>{headerContent}</View> : null}

        {showHeader ? (
          <View style={styles.header}>
            <Text style={styles.screenTitle}>일정</Text>
          </View>
        ) : null}

        {state.status === 'loading' ? (
          <View style={styles.card}>
            <ActivityIndicator color={theme.color.primary} />
            <Text style={styles.message}>일정을 불러오는 중...</Text>
          </View>
        ) : null}

        {state.status === 'success' ? (
          <>
            <DayItineraryContent
              legLoader={legLoader}
              tripId={tripId}
              day={date}
              travelMode={defaultTravelMode}
              renderScrollBody={(body) => (
                <View
                  ref={viewportRef}
                  collapsable={false}
                  style={styles.scroll}
                  onLayout={(event) => {
                    updateScrollLayout(event);
                    measureViewport();
                  }}
                >
                  <KeyboardAwareFormScrollView
                    ref={scrollViewRef}
                    contentContainerStyle={styles.scrollContent}
                    onContentSizeChange={updateScrollContentSize}
                    onScroll={updateScrollOffset}
                    scrollEnabled={!isReorderDragging}
                    scrollEventThrottle={16}
                    style={styles.scroll}
                  >
                    {body}
                    {footerContent}
                  </KeyboardAwareFormScrollView>
                </View>
              )}
              addPlaceDisabled={addPlaceBlocked}
              canMovePlaces={canMovePlaces}
              onAddPlace={addPlace}
              directReorderState={directReorderState}
              footerContent={
                defaultTravelMode && onDefaultTravelModeChange ? (
                  <DefaultTravelModeQuickSelector
                    disabled={travelModeSaving}
                    feedback={travelModeFeedback}
                    mode={defaultTravelMode}
                    onSelect={async (mode) => {
                      if (mode === defaultTravelMode) {
                        return;
                      }
                      setTravelModeSaving(true);
                      setTravelModeFeedback(null);
                      try {
                        await onDefaultTravelModeChange(mode);
                        setTravelModeFeedback('기본 이동 방식을 저장했어요.');
                      } catch {
                        setTravelModeFeedback('기본 이동 방식을 저장할 수 없어요. 잠시 후 다시 시도해주세요.');
                      } finally {
                        setTravelModeSaving(false);
                      }
                    }}
                  />
                ) : null
              }
              onCommitDirectReorder={(draft) => void commitDirectReorder(draft)}
              onRetryDirectReorder={() => void retryDirectReorder()}
              onUndoDirectReorder={() => {
                if (state.status === 'success') void undoDirectReorder(state.viewModel);
              }}
              editState={editState}
              focusRequest={contentFocusRequest}
              getReorderScrollOffsetY={getReorderScrollOffsetY}
              onFocusRequestHandled={() => {
                if (contentFocusRequest?.target.kind === 'lodgingPanel') {
                  scrollViewRef.current?.scrollToEnd({ animated: false });
                }
                clearContentFocusRequest();
              }}
              onCopyAddress={(item) => void copyPlaceAddress(item)}
              onDeletePlace={beginDelete}
              onCancelEdit={cancelEdit}
              onEditPlace={beginEdit}
              onMovePlace={beginMove}
              onExitReorderMode={cancelReorder}
              lodgingPickerState={lodgingPickerState}
              lodgingState={lodgingState}
              onCancelLodgingPicker={cancelLodgingPicker}
              onClearCurrentLodging={() => void submitClearCurrentLodging()}
              onMoveReorderItem={moveReorderItem}
              onDirections={(item) => void openDirections(item, defaultTravelMode)}
              onClearMapFeedback={clearMapActionFeedback}
              onReorderDragActiveChange={(active) => {
                if (active) measureViewport();
                setReorderDragActive(active);
              }}
              onReorderDragMove={(windowY) => requestReorderAutoScroll(windowY - viewportTop.current)}
              onOpenLodgingSearchRegister={openLodgingSearchRegister}
              onSaveReorder={() => void submitReorder()}
              onSelectLodgingPlace={(option) => void submitSelectLodgingPlace(option)}
              onSubmitEdit={() => void submitEdit()}
              onUpdateEditValues={updateEditValues}
              mapActionFeedback={mapActionFeedback}
              moveFeedback={moveFeedback}
              moveState={moveState}
              onReloadSharedUpdate={requestSharedUpdateReload}
              onCancelMove={cancelMove}
              onSelectMoveTarget={submitMoveToDay}
              reorderFeedback={reorderFeedback}
              reorderState={reorderState}
              sharedUpdateBanner={sharedUpdateBanner}
              sharedUpdateReloadDisabled={sharedUpdateReloadDisabled}
              viewModel={state.viewModel}
            />
          </>
        ) : null}

        {state.status === 'auth' ? (
          <View style={styles.card}>
            <Text style={styles.errorTitle}>다시 로그인해주세요.</Text>
            <Pressable accessibilityRole="button" onPress={goToLogin} style={styles.button}>
              <Text style={styles.buttonText}>로그인하기</Text>
            </Pressable>
          </View>
        ) : null}

        {state.status === 'notFound' ? (
          <View style={styles.card}>
            <Text style={styles.errorTitle}>{state.title}</Text>
            <Text style={styles.message}>{state.helper}</Text>
            <Pressable accessibilityRole="button" onPress={backToItinerary} style={styles.button}>
              <Text style={styles.buttonText}>일정으로</Text>
            </Pressable>
          </View>
        ) : null}

        {state.status === 'error' ? (
          <View style={styles.card}>
            <Text style={styles.errorTitle}>{state.title}</Text>
            <Text style={styles.message}>{state.helper}</Text>
            <Pressable accessibilityRole="button" onPress={() => void load()} style={styles.button}>
              <Text style={styles.buttonText}>다시 시도</Text>
            </Pressable>
          </View>
        ) : null}
      </View>
      {isDeleteModalVisible && deleteState.status !== 'idle' ? (
        <DeletePlaceConfirmationModal
          deleteState={deleteState}
          onCancel={cancelDelete}
          onConfirm={() => void submitDelete()}
        />
      ) : null}
    </ScreenBackground>
  );
}

type DefaultTravelModeQuickSelectorProps = {
  disabled: boolean;
  feedback: string | null;
  mode: TripDefaultTravelMode;
  onSelect: (mode: TripDefaultTravelMode) => void;
};

function DefaultTravelModeQuickSelector({ disabled, feedback, mode, onSelect }: DefaultTravelModeQuickSelectorProps) {
  const [expanded, setExpanded] = useState(false);
  const viewModel = buildTripDefaultTravelModeSelectorViewModel(mode);

  const selectedLabel = viewModel.options.find((option) => option.selected)?.label;

  return (
    <View style={travelStyles.container}>
      <Pressable
        accessibilityHint="눌러서 이동 방식을 바꿔요."
        accessibilityLabel={`기본 이동 방식 ${selectedLabel ?? ''}`}
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        onPress={() => setExpanded(!expanded)}
        style={({ pressed }) => [travelStyles.row, pressed ? travelStyles.pressed : null]}
      >
        <IconTile tone="blue">
          <Bus color={iconTileColor('blue')} size={V3_ICON_SIZE} strokeWidth={2} />
        </IconTile>
        <View style={travelStyles.body}>
          <Text style={travelStyles.label}>기본 이동 방식</Text>
          <Text style={travelStyles.caption}>{selectedLabel}</Text>
        </View>
        {expanded ? (
          <ChevronDown color={theme.color.v3.chevron} size={17} strokeWidth={2} />
        ) : (
          <ChevronRight color={theme.color.v3.chevron} size={17} strokeWidth={2} />
        )}
      </Pressable>
      {expanded ? (
        <View style={styles.defaultTravelModeOptions}>
          {viewModel.options.map((option) => (
            <Pressable
              accessibilityLabel={option.accessibilityLabel}
              accessibilityRole="button"
              accessibilityState={option.accessibilityState}
              disabled={disabled}
              key={option.mode}
              onPress={() => onSelect(option.mode)}
              style={[
                styles.defaultTravelModeChip,
                option.selected ? styles.defaultTravelModeChipSelected : null,
                disabled ? styles.defaultTravelModeChipDisabled : null,
              ]}
            >
              <Text
                style={[
                  styles.defaultTravelModeChipText,
                  option.selected ? styles.defaultTravelModeChipTextSelected : null,
                ]}
              >
                {option.label}
              </Text>
            </Pressable>
          ))}
        </View>
      ) : null}
      {feedback ? <Text style={styles.defaultTravelModeFeedback}>{feedback}</Text> : null}
    </View>
  );
}

// Mock 01 `.row`: lives inside the shared lodging/travel V3Card, so no own border or background.
const travelStyles = StyleSheet.create({
  body: { flex: 1, minWidth: 0 },
  caption: {
    color: theme.color.v3.muted,
    fontFamily: theme.font.family.regular,
    fontSize: 14,
    lineHeight: 20,
    marginTop: 3,
  },
  container: { gap: theme.space[2] },
  label: {
    color: theme.color.v3.ink,
    fontFamily: theme.font.family.bold,
    fontSize: 16,
    fontWeight: theme.font.weight.bold,
    lineHeight: 23,
  },
  pressed: { opacity: 0.72 },
  row: { alignItems: 'center', flexDirection: 'row', gap: 12, minHeight: 64 },
});
