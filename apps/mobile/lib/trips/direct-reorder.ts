import type { DayItineraryViewModel } from './day-itinerary';
import {
  buildDayItineraryReorderDraft,
  hasDayItineraryReorderChanges,
  moveDayItineraryReorderItem,
  type DayItineraryReorderDraftViewModel,
} from './reorder-itinerary';

/** Hold time on a timeline handle before vertical dragging starts. */
export const ITINERARY_DRAG_LONG_PRESS_MS = 350;

export const directReorderCopy = {
  handleHint: '잠깐 누른 채 위아래로 끌면 순서가 바뀌어요.',
  moveUp: '위로 이동',
  moveDown: '아래로 이동',
  saving: '순서를 저장하는 중...',
  saved: '순서를 바꿨어요.',
  undo: '되돌리기',
  undone: '순서를 되돌렸어요.',
  failed: '순서를 저장하지 못해 원래 순서로 돌려놨어요.',
  undoUnavailable: '일정이 바뀌어 되돌릴 수 없어요.',
  retry: '다시 시도',
} as const;

export function reorderDraftItemIds(draft: DayItineraryReorderDraftViewModel): string[] {
  return draft.items.map((item) => item.id);
}

/** One-step move used by keyboard arrows and screen-reader adjust actions. */
export function buildStepReorderDraft(
  viewModel: DayItineraryViewModel,
  itemId: string,
  delta: -1 | 1,
): DayItineraryReorderDraftViewModel | null {
  const draft = buildDayItineraryReorderDraft(viewModel);
  if (!draft) {
    return null;
  }
  const fromIndex = draft.items.findIndex((item) => item.id === itemId);
  const toIndex = fromIndex + delta;
  if (fromIndex < 0 || toIndex < 0 || toIndex >= draft.items.length) {
    return null;
  }
  return moveDayItineraryReorderItem(draft, fromIndex, toIndex);
}

/**
 * Draft that restores `previousIds` from the freshly saved itinerary, so every move carries the server's new
 * version. Returns null when items were added/removed meanwhile or when nothing would move.
 */
export function buildUndoReorderDraft(
  viewModel: DayItineraryViewModel,
  previousIds: readonly string[],
): DayItineraryReorderDraftViewModel | null {
  const draft = buildDayItineraryReorderDraft(viewModel);
  if (!draft || draft.items.length !== previousIds.length) {
    return null;
  }
  const byId = new Map(draft.items.map((item) => [item.id, item]));
  if (previousIds.some((id) => !byId.has(id))) {
    return null;
  }
  const restored: DayItineraryReorderDraftViewModel = {
    ...draft,
    items: previousIds.map((id, index) => ({ ...byId.get(id)!, orderLabel: String(index + 1) })),
  };
  return hasDayItineraryReorderChanges(restored) ? restored : null;
}

export function resolveHandleKeyDelta(key: string): -1 | 1 | null {
  if (key === 'ArrowUp') return -1;
  if (key === 'ArrowDown') return 1;
  return null;
}

export type DirectReorderIntent = 'reorder' | 'undo';

/** Save lifecycle for drag/step reorders done directly on the timeline (no separate reorder mode). */
export type DirectReorderState =
  | { status: 'idle' }
  | { status: 'saving'; draft: DayItineraryReorderDraftViewModel; intent: DirectReorderIntent }
  | { status: 'saved'; message: string; previousIds: string[] | null }
  | { status: 'failed'; message: string; draft: DayItineraryReorderDraftViewModel; intent: DirectReorderIntent };
