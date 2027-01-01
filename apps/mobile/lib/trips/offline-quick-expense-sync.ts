import type {
  CreateQuickExpenseRequest,
  CreateQuickExpenseResponse,
  CreateTripExpenseRequest,
} from '@i-um/api-contract';

import type { OfflineQuickExpenseQueueItem, OfflineQuickExpenseStore } from './offline-quick-expense-store';

export type OfflineQuickExpenseCreate = (
  tripId: string,
  tripDayId: string,
  request: CreateQuickExpenseRequest,
) => Promise<CreateQuickExpenseResponse>;

export type OfflineQuickExpenseSyncResult = {
  attemptedCount: number;
  syncedCount: number;
  failedCount: number;
  pendingCount: number;
};

export type OfflineQuickExpenseSyncFailureKind = 'pending' | 'failed';

type SyncOptions = {
  store: OfflineQuickExpenseStore;
  createQuickExpense: OfflineQuickExpenseCreate;
  createTripExpense?: (
    tripId: string,
    request: CreateTripExpenseRequest & { requestId?: string },
  ) => Promise<CreateQuickExpenseResponse>;
  onSaved?: (response: CreateQuickExpenseResponse) => void;
  canSend?: (item: OfflineQuickExpenseQueueItem) => Promise<boolean>;
  tripId?: string;
  ownerUserId?: string;
  itemId?: string;
  errorMessage?: (error: unknown, item: OfflineQuickExpenseQueueItem) => string;
  toFailureKind?: (error: unknown, item: OfflineQuickExpenseQueueItem) => OfflineQuickExpenseSyncFailureKind;
};

const syncTails = new WeakMap<OfflineQuickExpenseStore, Promise<void>>();

export function syncOfflineQuickExpenses(options: SyncOptions): Promise<OfflineQuickExpenseSyncResult> {
  const prior = syncTails.get(options.store) ?? Promise.resolve();
  const run = prior.then(() => syncQueue(options));
  syncTails.set(
    options.store,
    run.then(
      () => undefined,
      () => undefined,
    ),
  );
  return run;
}

async function syncQueue({
  createQuickExpense,
  createTripExpense,
  canSend,
  onSaved,
  errorMessage = defaultOfflineQuickExpenseSyncErrorMessage,
  itemId,
  ownerUserId,
  store,
  tripId,
  toFailureKind = defaultOfflineQuickExpenseFailureKind,
}: SyncOptions): Promise<OfflineQuickExpenseSyncResult> {
  const items = (await store.listQueue(tripId, ownerUserId)).filter((item) => !itemId || item.id === itemId);
  let syncedCount = 0;
  let failedCount = 0;
  let pendingCount = 0;

  let attemptedCount = 0;
  for (const item of items) {
    if (item.deliveryUncertain || (!itemId && item.status === 'failed')) continue;
    if (item.endpoint === 'trip' && !createTripExpense) continue;
    const legacyTrip = item.endpoint === 'trip' && !item.request.requestId;
    if (legacyTrip && (item.status === 'syncing' || (item.status === 'pending' && item.attemptCount > 0))) {
      await store.markFailed(item.id, uncertainMessage, true);
      failedCount++;
      continue;
    }
    if (canSend && !(await canSend(item))) {
      pendingCount++;
      continue;
    }
    if (item.fullEntry) await store.clearFullDraft(item.fullEntry.scope, item.id);
    if (!(await store.claimSync(item))) continue;
    attemptedCount++;
    try {
      const response =
        item.endpoint === 'trip'
          ? await createTripExpense!(item.tripId, item.request as CreateTripExpenseRequest)
          : await createQuickExpense(item.tripId, item.tripDayId, ensureRequestClientMutationId(item));
      await store.markSynced(item.id);
      onSaved?.(response);
      syncedCount += 1;
    } catch (error) {
      const message = errorMessage(error, item);
      if (legacyTrip && errorStatus(error) !== 401 && toFailureKind(error, item) === 'pending') {
        await store.markFailed(item.id, uncertainMessage, true);
        failedCount++;
      } else if (toFailureKind(error, item) === 'failed') {
        await store.markFailed(item.id, message);
        failedCount += 1;
      } else {
        await store.markPending(item.id, message);
        pendingCount += 1;
      }
    }
  }

  return {
    attemptedCount,
    syncedCount,
    failedCount,
    pendingCount,
  };
}

const uncertainMessage = '저장 응답을 확인하지 못했어요. 장부에서 같은 지출을 확인해주세요.';

export function defaultOfflineQuickExpenseSyncErrorMessage(): string {
  return '연결되면 다시 저장해요. 로그인 상태와 네트워크를 확인해주세요.';
}

export function defaultOfflineQuickExpenseFailureKind(error: unknown): OfflineQuickExpenseSyncFailureKind {
  const status = errorStatus(error);
  if (status === undefined) {
    return 'pending';
  }
  if (status === 400 || status === 403 || status === 404 || status === 409 || status === 422) {
    return 'failed';
  }
  return 'pending';
}

function errorStatus(error: unknown): number | undefined {
  if (typeof error !== 'object' || error === null || !('status' in error)) {
    return undefined;
  }
  const status = (error as { status?: unknown }).status;
  return typeof status === 'number' ? status : undefined;
}

function ensureRequestClientMutationId(item: OfflineQuickExpenseQueueItem): CreateQuickExpenseRequest {
  const clientMutationId = item.request.clientMutationId?.trim() || item.id;
  return {
    ...item.request,
    clientMutationId,
  };
}
