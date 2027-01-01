import type { DayItineraryRowViewModel, DayItineraryViewModel } from '../trips/day-itinerary';
import type { DayItineraryDeleteFocusTarget } from '../trips/day-itinerary-edit';
import type { DayItineraryMoveTargetOption } from '../trips/move-itinerary';
import type {
  DayItineraryLodgingPickerState,
  DayItineraryLodgingState,
  DayItineraryReorderState,
  DeletePlaceConfirmationState,
  EditPlacePanelState,
} from './DayItineraryEditorParts';

export type DayItineraryState =
  | { status: 'loading' }
  | { status: 'success'; viewModel: DayItineraryViewModel }
  | { status: 'auth' }
  | { status: 'notFound'; title: string; helper: string }
  | { status: 'error'; title: string; helper: string };

export type EditState = { status: 'idle' } | EditPlacePanelState;

export type DeleteState = { status: 'idle' } | DeletePlaceConfirmationState;

export type ReorderState = DayItineraryReorderState;

export type MoveState =
  | { status: 'idle' }
  | {
      status: 'pickingTarget';
      item: DayItineraryRowViewModel;
      targetOptions: DayItineraryMoveTargetOption[];
      error?: { title: string; helper: string };
    }
  | {
      status: 'saving';
      item: DayItineraryRowViewModel;
      targetOptions: DayItineraryMoveTargetOption[];
      targetTripDayId: string;
    };

export type LodgingState = DayItineraryLodgingState;

export type LodgingPlacePickerState = DayItineraryLodgingPickerState;

export type DayItineraryMutationFailureHandler = (
  error: unknown,
  onReload: () => Promise<void>,
  onAuth?: () => void,
) => Promise<boolean>;

export type DayItineraryLoad = () => Promise<void>;
export type DayItineraryApplyResponse = (
  response: Awaited<ReturnType<typeof import('../trips/itinerary-api').getTripDayItinerary>>,
  requestSequence?: number,
) => boolean;
export type DayItineraryRequestContentFocus = (
  target: DayItineraryDeleteFocusTarget | { kind: 'deleteTrigger'; itemId: string },
) => void;
