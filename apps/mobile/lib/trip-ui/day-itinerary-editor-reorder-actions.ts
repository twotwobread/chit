import type { Dispatch, MutableRefObject, SetStateAction } from 'react';

import type { DayItineraryViewModel } from '../trips/day-itinerary';
import {
  DAY_ITINERARY_REORDER_CONFLICT_MESSAGE,
  type DayItineraryReorderDraftViewModel,
  buildDayItineraryReorderConflictViewModel,
  buildDayItineraryReorderDraft,
  buildDayItineraryReorderSuccessViewModel,
  buildReorderScheduleItemsRequest,
  dayItineraryReorderFailureState,
  moveDayItineraryReorderItem,
  submitDayItineraryReorder,
} from '../trips/reorder-itinerary';
import {
  buildUndoReorderDraft,
  directReorderCopy,
  type DirectReorderIntent,
  type DirectReorderState,
} from '../trips/direct-reorder';
import { reorderScheduleItems } from '../trips/itinerary-api';
import { isApiStatus } from './day-itinerary-editor-errors';
import {
  type DayItineraryApplyResponse,
  type DayItineraryLoad,
  type DayItineraryMutationFailureHandler,
  type DeleteState,
  type EditState,
  type LodgingState,
  type ReorderState,
} from './DayItineraryEditorControllerTypes';

type DayItineraryReorderActionContext = {
  applyItineraryResponse: DayItineraryApplyResponse;
  clearMapActionFeedback: () => void;
  date?: string;
  directReorderStateRef: MutableRefObject<DirectReorderState>;
  deleteOriginFocusTargetRef: MutableRefObject<number | null>;
  handleRecoverableMutationError: DayItineraryMutationFailureHandler;
  load: DayItineraryLoad;
  reorderState: ReorderState;
  setDeleteState: Dispatch<SetStateAction<DeleteState>>;
  setDirectReorderState: (state: DirectReorderState) => void;
  setEditState: Dispatch<SetStateAction<EditState>>;
  setLodgingState: Dispatch<SetStateAction<LodgingState>>;
  setReorderFeedback: Dispatch<SetStateAction<string | null>>;
  setReorderState: Dispatch<SetStateAction<ReorderState>>;
  tripId?: string;
};

export function createDayItineraryReorderActions({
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
}: DayItineraryReorderActionContext) {
  const beginReorder = (viewModel: DayItineraryViewModel) => {
    const draft = buildDayItineraryReorderDraft(viewModel);
    if (!draft) {
      return;
    }

    setReorderFeedback(null);
    setEditState({ status: 'idle' });
    deleteOriginFocusTargetRef.current = null;
    setDeleteState({ status: 'idle' });
    setLodgingState({ status: 'idle' });
    clearMapActionFeedback();
    setReorderState({ status: 'editing', draft });
  };

  const moveReorderItem = (fromIndex: number, toIndex: number) => {
    setReorderState((current) => {
      if (current.status !== 'editing') {
        return current;
      }

      return {
        ...current,
        draft: moveDayItineraryReorderItem(current.draft, fromIndex, toIndex),
        error: undefined,
      };
    });
  };

  const submitReorder = async () => {
    if (
      !tripId ||
      !date ||
      (reorderState.status !== 'editing' && reorderState.status !== 'saving') ||
      reorderState.status === 'saving'
    ) {
      return;
    }

    const draft = reorderState.draft;
    if (!buildReorderScheduleItemsRequest(draft)) {
      return;
    }

    const submittingState: ReorderState = { ...reorderState, status: 'saving', error: undefined };
    setReorderState(submittingState);
    try {
      const response = await submitDayItineraryReorder(draft, (request) => reorderScheduleItems(tripId, date, request));
      if (!response) {
        setReorderState({ status: 'editing', draft });
        return;
      }
      const success = buildDayItineraryReorderSuccessViewModel(response);
      setReorderFeedback(success.reorderFeedback);
      setReorderState(success.reorderState);
      applyItineraryResponse(response);
    } catch (error) {
      if (
        await handleRecoverableMutationError(error, async () => {
          setReorderState({ status: 'idle' });
          await load();
        })
      ) {
        return;
      }
      if (isApiStatus(error, 409)) {
        const conflictViewModel = buildDayItineraryReorderConflictViewModel();
        setReorderState(conflictViewModel.reorderState);
        setReorderFeedback(conflictViewModel.reorderFeedback);
        await load();
        return;
      }

      const failure = dayItineraryReorderFailureState();
      setReorderState({
        ...submittingState,
        status: 'editing',
        error: { title: failure.title, helper: failure.helper },
      });
    }
  };

  /**
   * Saves a timeline drag immediately. The server itinerary is only replaced on success, so a failure leaves the
   * original order on screen and keeps the draft for a retry.
   */
  const commitDirectReorder = async (
    draft: DayItineraryReorderDraftViewModel,
    intent: DirectReorderIntent = 'reorder',
  ) => {
    if (!tripId || !date || directReorderStateRef.current.status === 'saving') {
      return;
    }
    const request = buildReorderScheduleItemsRequest(draft);
    if (!request) {
      return;
    }

    setReorderFeedback(null);
    clearMapActionFeedback();
    setDirectReorderState({ status: 'saving', draft, intent });
    try {
      const response = await reorderScheduleItems(tripId, date, request);
      applyItineraryResponse(response);
      setDirectReorderState(
        intent === 'undo'
          ? { status: 'saved', message: directReorderCopy.undone, previousIds: null }
          : {
              status: 'saved',
              message: directReorderCopy.saved,
              previousIds: draft.originalItems.map((item) => item.id),
            },
      );
    } catch (error) {
      if (
        await handleRecoverableMutationError(error, async () => {
          setDirectReorderState({ status: 'idle' });
          await load();
        })
      ) {
        return;
      }
      if (isApiStatus(error, 409)) {
        setDirectReorderState({ status: 'idle' });
        setReorderFeedback(DAY_ITINERARY_REORDER_CONFLICT_MESSAGE);
        await load();
        return;
      }
      setDirectReorderState({ status: 'failed', message: directReorderCopy.failed, draft, intent });
    }
  };

  const undoDirectReorder = async (viewModel: DayItineraryViewModel) => {
    const current = directReorderStateRef.current;
    if (current.status !== 'saved' || !current.previousIds) {
      return;
    }
    const undoDraft = buildUndoReorderDraft(viewModel, current.previousIds);
    if (!undoDraft) {
      setDirectReorderState({ status: 'saved', message: directReorderCopy.undoUnavailable, previousIds: null });
      return;
    }
    await commitDirectReorder(undoDraft, 'undo');
  };

  const retryDirectReorder = async () => {
    const current = directReorderStateRef.current;
    if (current.status === 'failed') {
      await commitDirectReorder(current.draft, current.intent);
    }
  };

  return {
    beginReorder,
    commitDirectReorder,
    moveReorderItem,
    retryDirectReorder,
    submitReorder,
    undoDirectReorder,
  };
}
