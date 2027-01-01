import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, AppState, type AppStateStatus } from 'react-native';

import type { TripDay, TripDestination } from '@i-um/api-contract';
import { router, useFocusEffect } from 'expo-router';

import { focusAccessibilityHandle } from './accessibility-focus';
import {
  dayItineraryApiStatus,
  handleDayItineraryAuthOrReloadError,
  isApiStatus,
  isDayItineraryAuthError,
} from './day-itinerary-editor-errors';
import { type DayItineraryContentFocusRequest, type DayItineraryContentFocusTarget } from './DayItineraryEditorParts';
import {
  type DayItineraryState,
  type DeleteState,
  type EditState,
  type LodgingPlacePickerState,
  type LodgingState,
  type MoveState,
  type ReorderState,
} from './DayItineraryEditorControllerTypes';
import { createDayItineraryDeleteActions } from './day-itinerary-editor-delete-actions';
import { createDayItineraryEditActions } from './day-itinerary-editor-edit-actions';
import { createDayItineraryLodgingActions } from './day-itinerary-editor-lodging-actions';
import { createDayItineraryReorderActions } from './day-itinerary-editor-reorder-actions';
import type { DirectReorderState } from '../trips/direct-reorder';
import { useDayItineraryMapActions } from './useDayItineraryMapActions';
import { useDayItineraryReorderAutoScroll } from './useDayItineraryReorderAutoScroll';
import {
  buildDayItineraryViewModel,
  dayItineraryFailureState,
  type DayItineraryRowViewModel,
} from '../trips/day-itinerary';
import {
  buildDayItineraryAddPlaceSearchRoute,
  dayItineraryLodgingInitialActionValue,
} from '../trips/day-itinerary-add-place-navigation';
import { resolveMapProvider } from '../trips/map-provider';
import { tripItineraryDayPath, tripItineraryPath } from '../trips/routes';
import { getTripDayItinerary, moveScheduleItemToDay } from '../trips/itinerary-api';
import {
  DAY_ITINERARY_MOVE_CONFLICT_MESSAGE,
  buildDayItineraryMoveFailureState,
  buildDayItineraryMoveRequest,
  buildDayItineraryMoveTargetOptions,
  requiresDayItineraryMoveStatusResetConfirmation,
} from '../trips/move-itinerary';
import {
  DAY_ITINERARY_SHARED_UPDATE_POLL_INTERVAL_MS,
  DAY_ITINERARY_SHARED_UPDATE_RELOAD_CONFIRMATION,
  buildDayItinerarySharedUpdateBanner,
  isDayItinerarySharedUpdateReloadDisabled,
  markDayItinerarySharedUpdateApplied,
  reduceDayItinerarySharedUpdateFromResponse,
  shouldReconcileDayItinerarySharedUpdate,
  type DayItinerarySharedUpdateLocalState,
  type DayItinerarySharedUpdateState,
} from '../trips/shared-itinerary-updates';

export type UseDayItineraryEditorControllerOptions = {
  tripId?: string;
  date?: string;
  initialAction?: string;
  tripDays?: TripDay[];
  tripDestinations?: TripDestination[];
  onRequestDayChange?: (dayId: string) => void;
};

export function useDayItineraryEditorController({
  tripId,
  date,
  initialAction,
  tripDays = [],
  tripDestinations = [],
  onRequestDayChange,
}: UseDayItineraryEditorControllerOptions) {
  const [state, setState] = useState<DayItineraryState>({ status: 'loading' });
  const [editState, setEditState] = useState<EditState>({ status: 'idle' });
  const [deleteState, setDeleteState] = useState<DeleteState>({ status: 'idle' });
  const [reorderState, setReorderState] = useState<ReorderState>({ status: 'idle' });
  const [moveState, setMoveState] = useState<MoveState>({ status: 'idle' });
  const [moveFeedback, setMoveFeedback] = useState<string | null>(null);
  const [lodgingState, setLodgingState] = useState<LodgingState>({ status: 'idle' });
  const [lodgingPickerState, setLodgingPickerState] = useState<LodgingPlacePickerState>({ status: 'idle' });
  const [reorderFeedback, setReorderFeedback] = useState<string | null>(null);
  const [directReorderState, setDirectReorderStateValue] = useState<DirectReorderState>({ status: 'idle' });
  const directReorderStateRef = useRef<DirectReorderState>({ status: 'idle' });
  const setDirectReorderState = useCallback((next: DirectReorderState) => {
    directReorderStateRef.current = next;
    setDirectReorderStateValue(next);
  }, []);
  const [contentFocusRequest, setContentFocusRequest] = useState<DayItineraryContentFocusRequest | null>(null);
  const [sharedUpdateState, setSharedUpdateState] = useState<DayItinerarySharedUpdateState>({
    baselineSignature: null,
    pendingSignature: null,
  });
  const [isAppActive, setIsAppActive] = useState(() => AppState.currentState === 'active');
  const {
    getReorderScrollOffsetY,
    isReorderDragging,
    requestReorderAutoScroll,
    scrollViewRef,
    setReorderDragActive,
    updateScrollContentSize,
    updateScrollLayout,
    updateScrollOffset,
  } = useDayItineraryReorderAutoScroll();
  const editStateRef = useRef<EditState>({ status: 'idle' });
  const deleteStateRef = useRef<DeleteState>({ status: 'idle' });
  const reorderStateRef = useRef<ReorderState>({ status: 'idle' });
  const moveStateRef = useRef<MoveState>({ status: 'idle' });
  const lodgingStateRef = useRef<LodgingState>({ status: 'idle' });
  const lodgingPickerStateRef = useRef<LodgingPlacePickerState>({ status: 'idle' });
  const sharedUpdateStateRef = useRef<DayItinerarySharedUpdateState>({
    baselineSignature: null,
    pendingSignature: null,
  });
  const appStateRef = useRef<AppStateStatus>(AppState.currentState);
  const appActiveRef = useRef(AppState.currentState === 'active');
  const screenFocusedRef = useRef(false);
  const sharedUpdatePollIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const sharedUpdatePollInFlightRef = useRef(false);
  const itineraryRequestSequenceRef = useRef(0);
  const latestHandledItineraryRequestRef = useRef(0);
  const deleteOriginFocusTargetRef = useRef<number | null>(null);
  const focusRequestIdRef = useRef(0);
  const handledInitialActionRef = useRef<string | null>(null);

  const updateSharedUpdateState = useCallback((nextState: DayItinerarySharedUpdateState) => {
    sharedUpdateStateRef.current = nextState;
    setSharedUpdateState(nextState);
  }, []);

  const getSharedUpdateLocalState = useCallback(
    (): DayItinerarySharedUpdateLocalState => ({
      reorderStatus: reorderStateRef.current.status,
      createStatus: 'idle',
      editStatus: editStateRef.current.status,
      deleteStatus: deleteStateRef.current.status,
      moveStatus: moveStateRef.current.status,
      lodgingStatus: lodgingStateRef.current.status,
      lodgingPickerStatus: lodgingPickerStateRef.current.status,
    }),
    [],
  );

  const nextItineraryRequestSequence = useCallback(() => {
    itineraryRequestSequenceRef.current += 1;
    return itineraryRequestSequenceRef.current;
  }, []);

  const applyItineraryResponse = useCallback(
    (response: Awaited<ReturnType<typeof getTripDayItinerary>>, requestSequence?: number) => {
      const sequence = requestSequence ?? nextItineraryRequestSequence();
      if (sequence < latestHandledItineraryRequestRef.current) {
        return false;
      }

      latestHandledItineraryRequestRef.current = sequence;
      updateSharedUpdateState(markDayItinerarySharedUpdateApplied(response));
      setState({ status: 'success', viewModel: buildDayItineraryViewModel(response) });
      return true;
    },
    [nextItineraryRequestSequence, updateSharedUpdateState],
  );

  const handleItineraryFetchError = useCallback((error: unknown, options: { background: boolean }) => {
    if (isDayItineraryAuthError(error)) {
      setState({ status: 'auth' });
      return;
    }

    const apiStatus = dayItineraryApiStatus(error);
    if (apiStatus) {
      const failure = dayItineraryFailureState(apiStatus);
      if (failure.status === 'notFound') {
        setState({ status: 'notFound', title: failure.title, helper: failure.helper });
        return;
      }
      if (!options.background) {
        setState({ status: 'error', title: failure.title, helper: failure.helper });
      }
      return;
    }

    if (!options.background) {
      const failure = dayItineraryFailureState();
      setState({ status: 'error', title: failure.title, helper: failure.helper });
    }
  }, []);

  const enterAuthState = useCallback(() => {
    setState({ status: 'auth' });
  }, []);

  const handleRecoverableMutationError = useCallback(
    async (error: unknown, onReload: () => Promise<void>, onAuth: () => void = enterAuthState) =>
      handleDayItineraryAuthOrReloadError(error, { onAuth, onReload }),
    [enterAuthState],
  );

  useEffect(() => {
    editStateRef.current = editState;
  }, [editState]);

  useEffect(() => {
    deleteStateRef.current = deleteState;
  }, [deleteState]);

  useEffect(() => {
    reorderStateRef.current = reorderState;
  }, [reorderState]);

  useEffect(() => {
    moveStateRef.current = moveState;
  }, [moveState]);

  useEffect(() => {
    lodgingStateRef.current = lodgingState;
  }, [lodgingState]);

  useEffect(() => {
    lodgingPickerStateRef.current = lodgingPickerState;
  }, [lodgingPickerState]);

  const discardReorder = useCallback(() => {
    setReorderDragActive(false);
    setReorderFeedback(null);
    setReorderState({ status: 'idle' });
  }, [setReorderDragActive]);

  const mapProvider = resolveMapProvider(tripDestinations);
  const { clearMapActionFeedback, copyPlaceAddress, mapActionFeedback, openDirections } = useDayItineraryMapActions({
    discardReorder,
    mapProvider,
  });

  const load = useCallback(
    async (keepViewport = false) => {
      if (!tripId || !date) {
        const notFound = dayItineraryFailureState(404);
        updateSharedUpdateState({ baselineSignature: null, pendingSignature: null });
        setState({ status: 'notFound', title: notFound.title, helper: notFound.helper });
        return;
      }

      const requestSequence = nextItineraryRequestSequence();
      clearMapActionFeedback();
      if (!keepViewport) setState({ status: 'loading' });
      try {
        const response = await getTripDayItinerary(tripId, date);
        applyItineraryResponse(response, requestSequence);
      } catch (error) {
        if (requestSequence < latestHandledItineraryRequestRef.current) {
          return;
        }
        latestHandledItineraryRequestRef.current = requestSequence;
        handleItineraryFetchError(error, { background: false });
      }
    },
    [
      applyItineraryResponse,
      clearMapActionFeedback,
      date,
      handleItineraryFetchError,
      nextItineraryRequestSequence,
      tripId,
      updateSharedUpdateState,
    ],
  );

  const refetchSharedItinerary = useCallback(async () => {
    if (!tripId || !date || sharedUpdatePollInFlightRef.current) {
      return;
    }

    sharedUpdatePollInFlightRef.current = true;
    const requestSequence = nextItineraryRequestSequence();
    try {
      const response = await getTripDayItinerary(tripId, date);
      if (!screenFocusedRef.current || !appActiveRef.current || requestSequence < itineraryRequestSequenceRef.current) {
        return;
      }

      const reduction = reduceDayItinerarySharedUpdateFromResponse(
        sharedUpdateStateRef.current,
        response,
        getSharedUpdateLocalState(),
      );
      latestHandledItineraryRequestRef.current = requestSequence;

      if (reduction.decision === 'autoApply') {
        applyItineraryResponse(response, requestSequence);
        return;
      }

      updateSharedUpdateState(reduction.state);
    } catch (error) {
      if (!screenFocusedRef.current || !appActiveRef.current || requestSequence < itineraryRequestSequenceRef.current) {
        return;
      }
      handleItineraryFetchError(error, { background: true });
    } finally {
      sharedUpdatePollInFlightRef.current = false;
    }
  }, [
    applyItineraryResponse,
    date,
    getSharedUpdateLocalState,
    handleItineraryFetchError,
    nextItineraryRequestSequence,
    tripId,
    updateSharedUpdateState,
  ]);

  const stopSharedUpdatePolling = useCallback(() => {
    if (sharedUpdatePollIntervalRef.current) {
      clearInterval(sharedUpdatePollIntervalRef.current);
      sharedUpdatePollIntervalRef.current = null;
    }
  }, []);

  const startSharedUpdatePolling = useCallback(() => {
    if (!tripId || !date || !appActiveRef.current || sharedUpdatePollIntervalRef.current) {
      return;
    }

    sharedUpdatePollIntervalRef.current = setInterval(() => {
      void refetchSharedItinerary();
    }, DAY_ITINERARY_SHARED_UPDATE_POLL_INTERVAL_MS);
  }, [date, refetchSharedItinerary, tripId]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextAppState) => {
      const wasActive = appStateRef.current === 'active';
      const nextIsActive = nextAppState === 'active';
      appStateRef.current = nextAppState;
      appActiveRef.current = nextIsActive;
      setIsAppActive(nextIsActive);

      if (!nextIsActive) {
        stopSharedUpdatePolling();
        return;
      }

      if (screenFocusedRef.current) {
        startSharedUpdatePolling();
        if (!wasActive) {
          void refetchSharedItinerary();
        }
      }
    });

    return () => subscription.remove();
  }, [refetchSharedItinerary, startSharedUpdatePolling, stopSharedUpdatePolling]);

  useEffect(() => {
    if (!tripId || !date || !screenFocusedRef.current || !isAppActive) {
      return;
    }

    if (!shouldReconcileDayItinerarySharedUpdate(sharedUpdateState, getSharedUpdateLocalState())) {
      return;
    }

    void refetchSharedItinerary();
  }, [
    date,
    editState.status,
    deleteState.status,
    getSharedUpdateLocalState,
    isAppActive,
    lodgingPickerState.status,
    lodgingState.status,
    moveState.status,
    refetchSharedItinerary,
    reorderState.status,
    sharedUpdateState,
    tripId,
  ]);

  useFocusEffect(
    useCallback(() => {
      screenFocusedRef.current = true;
      void load();
      if (appActiveRef.current) {
        startSharedUpdatePolling();
      }

      return () => {
        screenFocusedRef.current = false;
        stopSharedUpdatePolling();
        updateSharedUpdateState({ baselineSignature: null, pendingSignature: null });
        setReorderDragActive(false);
        if (reorderStateRef.current.status === 'editing') {
          setReorderFeedback(null);
          setReorderState({ status: 'idle' });
        }
        if (moveStateRef.current.status !== 'idle') {
          setMoveFeedback(null);
          setMoveState({ status: 'idle' });
        }
      };
    }, [load, setReorderDragActive, startSharedUpdatePolling, stopSharedUpdatePolling, updateSharedUpdateState]),
  );

  const requestContentFocus = useCallback((target: DayItineraryContentFocusTarget) => {
    focusRequestIdRef.current += 1;
    setContentFocusRequest({ id: focusRequestIdRef.current, target });
  }, []);

  const clearContentFocusRequest = useCallback(() => {
    setContentFocusRequest(null);
  }, []);

  const focusDeleteOrigin = useCallback(
    (itemId: string) => {
      const originFocusTarget = deleteOriginFocusTargetRef.current;
      deleteOriginFocusTargetRef.current = null;
      if (focusAccessibilityHandle(originFocusTarget)) {
        return;
      }
      requestContentFocus({ kind: 'deleteTrigger', itemId });
    },
    [requestContentFocus],
  );

  const discardDayScreenLocalState = useCallback(() => {
    setReorderDragActive(false);
    setEditState({ status: 'idle' });
    setDeleteState({ status: 'idle' });
    setReorderState({ status: 'idle' });
    setMoveState({ status: 'idle' });
    setMoveFeedback(null);
    setLodgingState({ status: 'idle' });
    setLodgingPickerState({ status: 'idle' });
    setReorderFeedback(null);
    clearMapActionFeedback();
    setContentFocusRequest(null);
    deleteOriginFocusTargetRef.current = null;
  }, [clearMapActionFeedback, setReorderDragActive]);

  const reloadLatestSharedUpdate = useCallback(async () => {
    discardDayScreenLocalState();
    await load();
  }, [discardDayScreenLocalState, load]);

  const requestSharedUpdateReload = useCallback(() => {
    const localState = getSharedUpdateLocalState();
    if (isDayItinerarySharedUpdateReloadDisabled(localState)) {
      return;
    }

    Alert.alert(
      DAY_ITINERARY_SHARED_UPDATE_RELOAD_CONFIRMATION.title,
      DAY_ITINERARY_SHARED_UPDATE_RELOAD_CONFIRMATION.helper,
      [
        {
          text: DAY_ITINERARY_SHARED_UPDATE_RELOAD_CONFIRMATION.cancelLabel,
          style: 'cancel',
        },
        {
          text: DAY_ITINERARY_SHARED_UPDATE_RELOAD_CONFIRMATION.confirmLabel,
          style: 'destructive',
          onPress: () => {
            void reloadLatestSharedUpdate();
          },
        },
      ],
    );
  }, [getSharedUpdateLocalState, reloadLatestSharedUpdate]);

  const backToItinerary = () => {
    if (tripId && date) {
      router.replace(tripItineraryDayPath(tripId, date));
      return;
    }
    if (tripId) {
      router.replace(tripItineraryPath(tripId));
      return;
    }
    router.replace('/');
  };

  const { beginEdit, cancelEdit, submitEdit, updateEditValues } = createDayItineraryEditActions({
    clearMapActionFeedback,
    date,
    deleteOriginFocusTargetRef,
    discardReorder,
    editState,
    handleRecoverableMutationError,
    load: () => load(true),
    setDeleteState,
    setEditState,
    setLodgingState,
    state,
    tripId,
  });

  const { beginReorder, commitDirectReorder, moveReorderItem, retryDirectReorder, submitReorder, undoDirectReorder } =
    createDayItineraryReorderActions({
      applyItineraryResponse,
      clearMapActionFeedback,
      date,
      directReorderStateRef,
      deleteOriginFocusTargetRef,
      handleRecoverableMutationError,
      load,
      reorderState,
      setDeleteState,
      setDirectReorderState,
      setEditState,
      setLodgingState,
      setReorderFeedback,
      setReorderState,
      tripId,
    });

  useEffect(() => {
    if (!initialAction || handledInitialActionRef.current === initialAction || state.status !== 'success') {
      return;
    }

    if (initialAction === 'reorder') {
      handledInitialActionRef.current = initialAction;
      beginReorder(state.viewModel);
      return;
    }
    if (initialAction === dayItineraryLodgingInitialActionValue) {
      handledInitialActionRef.current = initialAction;
      requestContentFocus({ kind: 'lodgingPanel' });
    }
    // The entry functions intentionally use latest local state setters and are recreated per render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialAction, state]);

  const cancelReorder = () => {
    discardReorder();
  };

  const beginMove = useCallback(
    (item: DayItineraryRowViewModel) => {
      if (!date) {
        return;
      }
      const targetOptions = buildDayItineraryMoveTargetOptions(tripDays, date);
      if (targetOptions.length === 0) {
        return;
      }
      setReorderFeedback(null);
      setMoveFeedback(null);
      setEditState({ status: 'idle' });
      deleteOriginFocusTargetRef.current = null;
      setDeleteState({ status: 'idle' });
      setLodgingState({ status: 'idle' });
      clearMapActionFeedback();
      setMoveState({ status: 'pickingTarget', item, targetOptions });
    },
    [clearMapActionFeedback, date, tripDays],
  );

  const cancelMove = useCallback(() => {
    setMoveState({ status: 'idle' });
  }, []);

  const submitMoveToDay = useCallback(
    (targetTripDayId: string) => {
      if (!tripId || !date || moveState.status !== 'pickingTarget') {
        return;
      }
      const { item, targetOptions } = moveState;
      const execute = async () => {
        setMoveState({ status: 'saving', item, targetOptions, targetTripDayId });
        try {
          const response = await moveScheduleItemToDay(
            tripId,
            date,
            item.id,
            buildDayItineraryMoveRequest(item, targetTripDayId),
          );
          setMoveFeedback(null);
          setMoveState({ status: 'idle' });
          applyItineraryResponse({ day: response.targetDay, scheduleItems: response.targetScheduleItems });
          onRequestDayChange?.(response.targetDay.id);
        } catch (error) {
          if (
            await handleRecoverableMutationError(error, async () => {
              setMoveState({ status: 'idle' });
              await load();
            })
          ) {
            return;
          }
          if (isApiStatus(error, 409)) {
            setMoveState({ status: 'idle' });
            setMoveFeedback(DAY_ITINERARY_MOVE_CONFLICT_MESSAGE);
            await load();
            return;
          }
          const failure = buildDayItineraryMoveFailureState();
          setMoveState({ status: 'pickingTarget', item, targetOptions, error: failure });
        }
      };

      if (requiresDayItineraryMoveStatusResetConfirmation(item)) {
        Alert.alert('진행 상태를 초기화할까요?', '도착/건너뛴 일정은 다른 Day로 이동하면 진행 상태가 초기화돼요.', [
          { text: '취소', style: 'cancel' },
          { text: '이동', style: 'destructive', onPress: () => void execute() },
        ]);
        return;
      }

      void execute();
    },
    [applyItineraryResponse, date, handleRecoverableMutationError, load, moveState, onRequestDayChange, tripId],
  );

  const { beginDelete, cancelDelete, submitDelete } = createDayItineraryDeleteActions({
    clearMapActionFeedback,
    date,
    deleteOriginFocusTargetRef,
    deleteState,
    discardReorder,
    enterAuthState,
    focusDeleteOrigin,
    handleRecoverableMutationError,
    load,
    requestContentFocus,
    setDeleteState,
    setEditState,
    setLodgingState,
    state,
    tripId,
  });

  const {
    cancelLodgingPicker,
    openLodgingPlaceSelection,
    openLodgingSearchRegister,
    submitClearCurrentLodging,
    submitClearLodging,
    submitSelectLodgingPlace,
    submitSetLodging,
  } = createDayItineraryLodgingActions({
    clearMapActionFeedback,
    date,
    deleteOriginFocusTargetRef,
    discardReorder,
    enterAuthState,
    handleRecoverableMutationError,
    load,
    lodgingState,
    setDeleteState,
    setEditState,
    setLodgingPickerState,
    setLodgingState,
    state,
    tripId,
  });

  const sharedUpdateLocalState: DayItinerarySharedUpdateLocalState = {
    reorderStatus: reorderState.status,
    createStatus: 'idle',
    editStatus: editState.status,
    deleteStatus: deleteState.status,
    moveStatus: moveState.status,
    lodgingStatus: lodgingState.status,
    lodgingPickerStatus: lodgingPickerState.status,
  };
  const sharedUpdateBanner = buildDayItinerarySharedUpdateBanner(sharedUpdateState);
  const sharedUpdateReloadDisabled = isDayItinerarySharedUpdateReloadDisabled(sharedUpdateLocalState);
  const isDeleteModalVisible = deleteState.status === 'confirming' || deleteState.status === 'deleting';

  const addPlace = () => {
    if (tripId && date) {
      router.push(buildDayItineraryAddPlaceSearchRoute(tripId, date));
    }
  };

  const goToLogin = () => {
    router.replace('/login');
  };

  return {
    addPlace,
    backToItinerary,
    cancelDelete,
    cancelEdit,
    cancelLodgingPicker,
    cancelReorder,
    clearContentFocusRequest,
    commitDirectReorder,
    directReorderState,
    contentFocusRequest,
    copyPlaceAddress,
    deleteState,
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
    openLodgingPlaceSelection,
    openLodgingSearchRegister,
    openDirections,
    clearMapActionFeedback,
    reorderFeedback,
    reorderState,
    requestReorderAutoScroll,
    requestSharedUpdateReload,
    retryDirectReorder,
    scrollViewRef,
    undoDirectReorder,
    beginMove,
    cancelMove,
    setReorderDragActive,
    sharedUpdateBanner,
    sharedUpdateReloadDisabled,
    state,
    submitClearCurrentLodging,
    submitClearLodging,
    submitDelete,
    submitEdit,
    submitMoveToDay,
    submitReorder,
    submitSelectLodgingPlace,
    submitSetLodging,
    updateEditValues,
    updateScrollContentSize,
    updateScrollLayout,
    updateScrollOffset,
    beginDelete,
    beginEdit,
    beginReorder,
  };
}
