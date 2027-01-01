import type { TripPlaceBookmark } from '@i-um/api-contract';

/**
 * Batch-add several trip bookmarks (가고 싶은 곳) to one Day.
 *
 * Appends run one request at a time through the single-item API with `duplicateConfirmed=false`, so existing
 * Day order is never touched, a retry after a partial failure cannot create same-Day duplicates, and the
 * selection order is kept for whatever was not added yet.
 */

export type BatchAppendItem = { bookmarkId: string; googlePlaceId: string; title: string };
export type BatchSkipReason = 'on-day' | 'duplicate' | 'no-place';
export type BatchSkip = { bookmarkId: string; name: string; reason: BatchSkipReason };
export type BatchPlan = { toAdd: BatchAppendItem[]; skipped: BatchSkip[] };
export type BatchResult = {
  added: string[];
  alreadyOnDay: string[];
  failed: { bookmarkId: string; error: unknown } | null;
  remaining: BatchAppendItem[];
};

const titleMaxLength = 120;
const fallbackTitle = '가고 싶은 곳';

export const batchSkipReasonLabel: Record<BatchSkipReason, string> = {
  'on-day': '이미 이 날 일정에 있어요',
  duplicate: '같은 장소를 이미 선택했어요',
  'no-place': '지도 위치가 없어 추가할 수 없어요',
};

export function toggleBatchSelection(selection: readonly string[], bookmarkId: string): string[] {
  return selection.includes(bookmarkId) ? selection.filter((id) => id !== bookmarkId) : [...selection, bookmarkId];
}

export function planBookmarkDayBatch(
  bookmarks: readonly TripPlaceBookmark[],
  selection: readonly string[],
  dayGooglePlaceIds: Iterable<string>,
): BatchPlan {
  const byId = new Map(bookmarks.map((b) => [b.id, b]));
  const onDay = new Set(dayGooglePlaceIds);
  const picked = new Set<string>();
  const toAdd: BatchAppendItem[] = [];
  const skipped: BatchSkip[] = [];
  for (const bookmarkId of new Set(selection)) {
    const bookmark = byId.get(bookmarkId);
    if (!bookmark) continue;
    const name = bookmark.place.name;
    const googlePlaceId = bookmark.place.routablePlace?.googlePlaceId?.trim();
    if (!googlePlaceId) {
      skipped.push({ bookmarkId, name, reason: 'no-place' });
    } else if (onDay.has(googlePlaceId)) {
      skipped.push({ bookmarkId, name, reason: 'on-day' });
    } else if (picked.has(googlePlaceId)) {
      skipped.push({ bookmarkId, name, reason: 'duplicate' });
    } else {
      picked.add(googlePlaceId);
      toAdd.push({ bookmarkId, googlePlaceId, title: scheduleTitle(name) });
    }
  }
  return { toAdd, skipped };
}

export async function runBookmarkDayBatch(
  items: readonly BatchAppendItem[],
  deps: {
    append: (item: BatchAppendItem) => Promise<unknown>;
    isDuplicate?: (error: unknown) => boolean;
    isActive?: () => boolean;
  },
): Promise<BatchResult> {
  const result: BatchResult = { added: [], alreadyOnDay: [], failed: null, remaining: [] };
  for (let index = 0; index < items.length; index++) {
    const item = items[index];
    if (deps.isActive && !deps.isActive()) {
      result.remaining = items.slice(index);
      return result;
    }
    try {
      await deps.append(item);
      result.added.push(item.bookmarkId);
    } catch (error) {
      if (deps.isDuplicate?.(error)) {
        result.alreadyOnDay.push(item.bookmarkId);
        continue;
      }
      result.failed = { bookmarkId: item.bookmarkId, error };
      result.remaining = items.slice(index);
      return result;
    }
  }
  return result;
}

export function batchAddResultMessage(dayLabel: string, result: BatchResult): string {
  const added = result.added.length;
  if (result.failed) {
    return `${added}곳을 추가했고 ${result.remaining.length}곳은 추가하지 못했어요. 다시 시도하면 남은 곳만 이어서 추가해요.`;
  }
  if (!added) return `선택한 곳이 모두 ${dayLabel} 일정에 이미 있어요.`;
  const skipped = result.alreadyOnDay.length;
  return `${dayLabel} 일정 끝에 ${added}곳을 추가했어요.${skipped ? ` 이미 있던 ${skipped}곳은 건너뛰었어요.` : ''}`;
}

export function batchAddFailureMessage(status: number | undefined): string {
  if (status === 429) return '장소 정보 요청이 많아요. 잠시 후 다시 시도해주세요.';
  if (status === 404) return '여행 일정을 찾지 못했어요. 화면을 새로고침해주세요.';
  if (status === 403) return '이 여행의 일정을 바꿀 권한이 없어요.';
  if (status === 409) return '다른 멤버가 일정을 바꾸는 중이에요. 다시 시도해주세요.';
  if (status && status >= 500) return '장소 정보를 확인하지 못했어요. 잠시 후 다시 시도해주세요.';
  return '연결이 불안정해요. 다시 시도해주세요.';
}

function scheduleTitle(name: string): string {
  const trimmed = name.trim();
  return trimmed ? trimmed.slice(0, titleMaxLength) : fallbackTitle;
}
