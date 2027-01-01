import { test } from 'node:test';
import assert from 'node:assert/strict';

import type { CreateQuickExpenseRequest } from '@i-um/api-contract';

import {
  buildOfflineQuickExpenseSyncSummary,
  createOfflineQuickExpenseStore,
  newOfflineQuickExpenseClientMutationId,
  type FullExpenseDraft,
  type OfflineQuickExpenseKeyValueStorage,
} from './offline-quick-expense-store';
import { syncOfflineQuickExpenses } from './offline-quick-expense-sync';

import { buildCreateQuickExpenseRequest, buildCreateTripExpenseRequest } from './quick-expense';
import { buildUpdateExpenseRequest } from './expense-edit';

class MemoryStorage implements OfflineQuickExpenseKeyValueStorage {
  readonly values = new Map<string, string>();

  async getItem(key: string): Promise<string | null> {
    return this.values.get(key) ?? null;
  }

  async setItem(key: string, value: string): Promise<void> {
    this.values.set(key, value);
  }

  async removeItem(key: string): Promise<void> {
    this.values.delete(key);
  }
}

class BlockingFirstDraftWriteStorage extends MemoryStorage {
  private firstDraftWriteBlocked = false;
  private releaseFirstDraftWrite: (() => void) | null = null;
  readonly firstDraftWriteStarted: Promise<void>;
  private resolveFirstDraftWriteStarted!: () => void;

  constructor() {
    super();
    this.firstDraftWriteStarted = new Promise((resolve) => {
      this.resolveFirstDraftWriteStarted = resolve;
    });
  }

  async setItem(key: string, value: string): Promise<void> {
    if (key.includes('/offline-quick-expense-drafts/') && !this.firstDraftWriteBlocked) {
      this.firstDraftWriteBlocked = true;
      this.resolveFirstDraftWriteStarted();
      await new Promise<void>((resolve) => {
        this.releaseFirstDraftWrite = resolve;
      });
    }
    await super.setItem(key, value);
  }

  releaseBlockedDraftWrite(): void {
    this.releaseFirstDraftWrite?.();
  }
}

function apiStatusError(status: number): Error & { status: number } {
  return Object.assign(new Error(`HTTP ${status}`), { status });
}

function quickRequest(overrides: Partial<CreateQuickExpenseRequest> = {}): CreateQuickExpenseRequest {
  return {
    scheduleItemId: 'item-a',
    tripPlaceId: null,
    amountMinor: 18500,
    currency: 'KRW',
    payerParticipantId: 'participant-a',
    splitPolicy: 'equal',
    participantIds: ['participant-a', 'participant-b'],
    includeInSettlement: true,
    clientMutationId: 'qe_test_001',
    memo: '현장 결제',
    ...overrides,
  };
}

function createQuickExpenseResponse(request: CreateQuickExpenseRequest) {
  return {
    expense: {
      id: `expense-${request.clientMutationId ?? 'missing'}`,
      anchorType: 'schedule_item' as const,
      tripDayId: 'day-a',
      scheduleItemId: request.scheduleItemId,
      expenseDate: '2026-07-23',
      displayTitle: '카페',
      place: null,
      amountMinor: request.amountMinor,
      currency: request.currency ?? 'KRW',
      expenseCategory: request.expenseCategory ?? 'etc',
      payer: { participantId: request.payerParticipantId, displayName: '민수', source: 'live' as const },
      clientMutationId: request.clientMutationId ?? null,
      splitPolicy: request.splitPolicy,
      splits: [],
      includeInSettlement: true,
      receipt: { status: 'none' as const, draftId: null },
      memo: request.memo ?? null,
      createdAt: '2026-07-23T10:00:00.000Z',
      updatedAt: '2026-07-23T10:00:00.000Z',
    },
  };
}

test('offline quick expense store persists queue items and draft data across instances', async () => {
  const storage = new MemoryStorage();
  const store = createOfflineQuickExpenseStore(storage, { now: () => '2026-07-23T10:00:00.000Z' });

  await store.enqueue({
    id: 'qe_test_001',
    ownerUserId: 'user-a',
    tripId: 'trip-a',
    tripDayId: 'day-a',
    request: quickRequest(),
  });
  await store.saveDraft({
    ownerUserId: 'user-a',
    tripId: 'trip-a',
    tripDayId: 'day-a',
    currency: 'VND',
    amountInput: '18,500',
    expenseKind: 'regular',
    itemId: 'item-a',
    payerParticipantId: 'participant-a',
    splitMode: 'equal',
    splitParticipantIds: ['participant-a', 'participant-b'],
    memoInput: '현장 결제',
    includeInSettlement: true,
  });

  const nextStore = createOfflineQuickExpenseStore(storage, { now: () => '2026-07-23T10:00:01.000Z' });
  assert.deepEqual(await nextStore.listQueue('trip-a', 'user-a'), [
    {
      id: 'qe_test_001',
      ownerUserId: 'user-a',
      tripId: 'trip-a',
      tripDayId: 'day-a',
      request: quickRequest(),
      status: 'pending',
      createdAt: '2026-07-23T10:00:00.000Z',
      updatedAt: '2026-07-23T10:00:00.000Z',
      attemptCount: 0,
      lastError: null,
    },
  ]);
  assert.deepEqual(await nextStore.loadDraft('user-a', 'trip-a', 'day-a'), {
    ownerUserId: 'user-a',
    tripId: 'trip-a',
    tripDayId: 'day-a',
    currency: 'VND',
    amountInput: '18,500',
    expenseKind: 'regular',
    itemId: 'item-a',
    payerParticipantId: 'participant-a',
    splitMode: 'equal',
    splitParticipantIds: ['participant-a', 'participant-b'],
    memoInput: '현장 결제',
    includeInSettlement: true,
    updatedAt: '2026-07-23T10:00:00.000Z',
  });
});

test('offline quick expense store uses per-item queue records instead of one mutable queue blob', async () => {
  const storage = new MemoryStorage();
  const store = createOfflineQuickExpenseStore(storage, { now: () => '2026-07-23T10:00:00.000Z' });

  await store.enqueue({
    id: 'qe_test_001',
    ownerUserId: 'user-a',
    tripId: 'trip-a',
    tripDayId: 'day-a',
    request: quickRequest(),
  });
  await store.enqueue({
    id: 'qe_test_002',
    ownerUserId: 'user-a',
    tripId: 'trip-a',
    tripDayId: 'day-a',
    request: quickRequest({ clientMutationId: 'qe_test_002' }),
  });

  assert.equal(storage.values.has('@i-um/offline-quick-expenses/v1/queue'), false);
  assert.ok(storage.values.has('@i-um/offline-quick-expenses/v2/index'));
  assert.ok(storage.values.has('@i-um/offline-quick-expenses/v2/items/qe_test_001'));
  assert.ok(storage.values.has('@i-um/offline-quick-expenses/v2/items/qe_test_002'));
});

test('offline quick expense draft writes are serialized so the latest edit wins', async () => {
  const storage = new BlockingFirstDraftWriteStorage();
  const store = createOfflineQuickExpenseStore(storage, { now: () => '2026-07-23T10:00:00.000Z' });

  const firstWrite = store.saveDraft({
    ownerUserId: 'user-a',
    tripId: 'trip-a',
    tripDayId: 'day-a',
    amountInput: '10',
    expenseKind: 'regular',
    itemId: 'item-a',
    payerParticipantId: 'participant-a',
    splitMode: 'equal',
    splitParticipantIds: ['participant-a'],
    memoInput: 'old',
    includeInSettlement: true,
  });
  await storage.firstDraftWriteStarted;
  const secondWrite = store.saveDraft({
    ownerUserId: 'user-a',
    tripId: 'trip-a',
    tripDayId: 'day-a',
    amountInput: '20',
    expenseKind: 'public_fund',
    itemId: 'item-a',
    payerParticipantId: 'participant-a',
    splitMode: 'equal',
    splitParticipantIds: ['participant-a'],
    memoInput: 'new',
    includeInSettlement: false,
  });

  storage.releaseBlockedDraftWrite();
  await Promise.all([firstWrite, secondWrite]);

  assert.deepEqual(await store.loadDraft('user-a', 'trip-a', 'day-a'), {
    ownerUserId: 'user-a',
    tripId: 'trip-a',
    tripDayId: 'day-a',
    amountInput: '20',
    expenseKind: 'public_fund',
    itemId: 'item-a',
    payerParticipantId: 'participant-a',
    splitMode: 'equal',
    splitParticipantIds: ['participant-a'],
    memoInput: 'new',
    includeInSettlement: false,
    updatedAt: '2026-07-23T10:00:00.000Z',
  });
});

test('offline quick expense store replaces an existing failed item when edited with the same id', async () => {
  const storage = new MemoryStorage();
  const store = createOfflineQuickExpenseStore(storage, { now: () => '2026-07-23T10:00:00.000Z' });
  await store.enqueue({
    id: 'qe_test_001',
    ownerUserId: 'user-a',
    tripId: 'trip-a',
    tripDayId: 'day-a',
    request: quickRequest(),
  });
  await store.markFailed('qe_test_001', '금액을 확인해주세요.');

  await store.enqueue({
    id: 'qe_test_001',
    ownerUserId: 'user-a',
    tripId: 'trip-a',
    tripDayId: 'day-a',
    request: quickRequest({ amountMinor: 20000, memo: '수정된 결제' }),
  });

  const items = await store.listQueue('trip-a', 'user-a');
  assert.equal(items.length, 1);
  assert.equal(items[0]?.id, 'qe_test_001');
  assert.equal(items[0]?.status, 'pending');
  assert.equal(items[0]?.request.amountMinor, 20000);
  assert.equal(items[0]?.request.memo, '수정된 결제');
  assert.equal(items[0]?.attemptCount, 0);
  assert.equal(items[0]?.lastError, null);
});

test('offline quick expense store tracks syncing failed and synced lifecycle', async () => {
  const storage = new MemoryStorage();
  const store = createOfflineQuickExpenseStore(storage, { now: () => '2026-07-23T10:00:00.000Z' });
  await store.enqueue({
    id: 'qe_test_001',
    ownerUserId: 'user-a',
    tripId: 'trip-a',
    tripDayId: 'day-a',
    request: quickRequest(),
  });

  await store.markSyncing('qe_test_001');
  assert.equal((await store.listQueue())[0]?.status, 'syncing');

  await store.markFailed('qe_test_001', '네트워크 연결을 확인해주세요.');
  assert.deepEqual(await store.listQueue('trip-a', 'user-a'), [
    {
      id: 'qe_test_001',
      ownerUserId: 'user-a',
      tripId: 'trip-a',
      tripDayId: 'day-a',
      request: quickRequest(),
      status: 'failed',
      createdAt: '2026-07-23T10:00:00.000Z',
      updatedAt: '2026-07-23T10:00:00.000Z',
      attemptCount: 1,
      lastError: '네트워크 연결을 확인해주세요.',
    },
  ]);

  await store.markSynced('qe_test_001');
  assert.deepEqual(await store.listQueue(), []);
});

test('offline quick expense sync keeps transient failures pending for later retry', async () => {
  const storage = new MemoryStorage();
  const store = createOfflineQuickExpenseStore(storage, { now: () => '2026-07-23T10:00:00.000Z' });
  await store.enqueue({
    id: 'qe_test_001',
    ownerUserId: 'user-a',
    tripId: 'trip-a',
    tripDayId: 'day-a',
    request: quickRequest(),
  });

  const result = await syncOfflineQuickExpenses({
    store,
    tripId: 'trip-a',
    ownerUserId: 'user-a',
    createQuickExpense: async () => {
      throw apiStatusError(503);
    },
  });

  assert.equal(result.syncedCount, 0);
  assert.equal(result.failedCount, 0);
  assert.equal(result.pendingCount, 1);
  assert.deepEqual(
    (await store.listQueue('trip-a', 'user-a')).map((item) => ({
      id: item.id,
      status: item.status,
      attemptCount: item.attemptCount,
    })),
    [{ id: 'qe_test_001', status: 'pending', attemptCount: 1 }],
  );
});

test('offline quick expense sync marks permanent API failures as failed', async () => {
  const storage = new MemoryStorage();
  const store = createOfflineQuickExpenseStore(storage, { now: () => '2026-07-23T10:00:00.000Z' });
  await store.enqueue({
    id: 'qe_test_001',
    ownerUserId: 'user-a',
    tripId: 'trip-a',
    tripDayId: 'day-a',
    request: quickRequest(),
  });

  const result = await syncOfflineQuickExpenses({
    store,
    tripId: 'trip-a',
    ownerUserId: 'user-a',
    createQuickExpense: async () => {
      throw apiStatusError(400);
    },
    errorMessage: () => '입력값을 다시 확인해주세요.',
  });

  assert.equal(result.failedCount, 1);
  assert.deepEqual(
    (await store.listQueue('trip-a', 'user-a')).map((item) => ({
      id: item.id,
      status: item.status,
      lastError: item.lastError,
    })),
    [{ id: 'qe_test_001', status: 'failed', lastError: '입력값을 다시 확인해주세요.' }],
  );
});

test('offline quick expense sync can retry one selected queue item', async () => {
  const storage = new MemoryStorage();
  const store = createOfflineQuickExpenseStore(storage, { now: () => '2026-07-23T10:00:00.000Z' });
  await store.enqueue({
    id: 'qe_test_001',
    ownerUserId: 'user-a',
    tripId: 'trip-a',
    tripDayId: 'day-a',
    request: quickRequest(),
  });
  await store.enqueue({
    id: 'qe_test_002',
    ownerUserId: 'user-a',
    tripId: 'trip-a',
    tripDayId: 'day-a',
    request: quickRequest({ clientMutationId: 'qe_test_002' }),
  });

  const calls: string[] = [];
  const result = await syncOfflineQuickExpenses({
    store,
    tripId: 'trip-a',
    ownerUserId: 'user-a',
    itemId: 'qe_test_002',
    createQuickExpense: async (_tripId, _tripDayId, request) => {
      calls.push(request.clientMutationId ?? 'missing');
      return createQuickExpenseResponse(request);
    },
  });

  assert.equal(result.syncedCount, 1);
  assert.deepEqual(calls, ['qe_test_002']);
  assert.deepEqual(
    (await store.listQueue('trip-a', 'user-a')).map((item) => item.id),
    ['qe_test_001'],
  );
});

test('offline quick expense sync retries persisted creates with idempotent clientMutationId and marks permanent failures', async () => {
  const storage = new MemoryStorage();
  const store = createOfflineQuickExpenseStore(storage, { now: () => '2026-07-23T10:00:00.000Z' });
  await store.enqueue({
    id: 'qe_test_001',
    ownerUserId: 'user-a',
    tripId: 'trip-a',
    tripDayId: 'day-a',
    request: quickRequest(),
  });
  await store.enqueue({
    id: 'qe_test_002',
    ownerUserId: 'user-a',
    tripId: 'trip-a',
    tripDayId: 'day-a',
    request: quickRequest({ clientMutationId: 'qe_test_002', amountMinor: 9000 }),
  });

  const calls: Array<{ tripId: string; tripDayId: string; request: CreateQuickExpenseRequest }> = [];
  const result = await syncOfflineQuickExpenses({
    store,
    tripId: 'trip-a',
    ownerUserId: 'user-a',
    createQuickExpense: async (tripId, tripDayId, request) => {
      calls.push({ tripId, tripDayId, request });
      if (request.clientMutationId === 'qe_test_002') {
        throw apiStatusError(400);
      }
      return {
        expense: {
          id: 'expense-a',
          anchorType: 'schedule_item',
          tripDayId,
          scheduleItemId: request.scheduleItemId,
          expenseDate: '2026-07-23',
          displayTitle: '카페',
          place: null,
          amountMinor: request.amountMinor,
          currency: request.currency ?? 'KRW',
          expenseCategory: request.expenseCategory ?? 'etc',
          payer: { participantId: request.payerParticipantId, displayName: '민수', source: 'live' },
          clientMutationId: request.clientMutationId ?? null,
          splitPolicy: request.splitPolicy,
          splits: [],
          includeInSettlement: true,
          receipt: { status: 'none', draftId: null },
          memo: request.memo ?? null,
          createdAt: '2026-07-23T10:00:00.000Z',
          updatedAt: '2026-07-23T10:00:00.000Z',
        },
      };
    },
    errorMessage: () => '연결되면 다시 저장해요.',
  });

  assert.equal(result.syncedCount, 1);
  assert.equal(result.failedCount, 1);
  assert.deepEqual(
    calls.map((call) => call.request.clientMutationId),
    ['qe_test_001', 'qe_test_002'],
  );
  assert.deepEqual(
    (await store.listQueue('trip-a', 'user-a')).map((item) => ({
      id: item.id,
      status: item.status,
      lastError: item.lastError,
    })),
    [{ id: 'qe_test_002', status: 'failed', lastError: '연결되면 다시 저장해요.' }],
  );
});

test('offline quick expense sync retries items left syncing by app interruption', async () => {
  const storage = new MemoryStorage();
  const store = createOfflineQuickExpenseStore(storage, { now: () => '2026-07-23T10:00:00.000Z' });
  await store.enqueue({
    id: 'qe_test_001',
    ownerUserId: 'user-a',
    tripId: 'trip-a',
    tripDayId: 'day-a',
    request: quickRequest(),
  });
  await store.markSyncing('qe_test_001');

  const result = await syncOfflineQuickExpenses({
    store,
    tripId: 'trip-a',
    ownerUserId: 'user-a',
    createQuickExpense: async () => ({
      expense: {
        id: 'expense-a',
        anchorType: 'schedule_item',
        tripDayId: 'day-a',
        scheduleItemId: 'item-a',
        expenseDate: '2026-07-23',
        displayTitle: '카페',
        place: null,
        amountMinor: 18500,
        currency: 'KRW',
        expenseCategory: 'etc',
        payer: { participantId: 'participant-a', displayName: '민수', source: 'live' },
        clientMutationId: 'qe_test_001',
        splitPolicy: 'equal',
        splits: [],
        includeInSettlement: true,
        receipt: { status: 'none', draftId: null },
        memo: '현장 결제',
        createdAt: '2026-07-23T10:00:00.000Z',
        updatedAt: '2026-07-23T10:00:00.000Z',
      },
    }),
  });

  assert.equal(result.syncedCount, 1);
  assert.deepEqual(await store.listQueue('trip-a', 'user-a'), []);
});

test('offline quick expense sync only uploads records for the current owner', async () => {
  const storage = new MemoryStorage();
  const store = createOfflineQuickExpenseStore(storage, { now: () => '2026-07-23T10:00:00.000Z' });
  await store.enqueue({
    id: 'qe_user_a',
    ownerUserId: 'user-a',
    tripId: 'trip-a',
    tripDayId: 'day-a',
    request: quickRequest(),
  });
  await store.enqueue({
    id: 'qe_user_b',
    ownerUserId: 'user-b',
    tripId: 'trip-a',
    tripDayId: 'day-a',
    request: quickRequest({ clientMutationId: 'qe_user_b' }),
  });

  const calls: string[] = [];
  await syncOfflineQuickExpenses({
    store,
    tripId: 'trip-a',
    ownerUserId: 'user-a',
    createQuickExpense: async (_tripId, _tripDayId, request) => {
      calls.push(request.clientMutationId ?? 'missing');
      return {
        expense: {
          id: 'expense-a',
          anchorType: 'schedule_item',
          tripDayId: 'day-a',
          scheduleItemId: 'item-a',
          expenseDate: '2026-07-23',
          displayTitle: '카페',
          place: null,
          amountMinor: 18500,
          currency: 'KRW',
          expenseCategory: 'etc',
          payer: { participantId: 'participant-a', displayName: '민수', source: 'live' },
          clientMutationId: request.clientMutationId ?? null,
          splitPolicy: 'equal',
          splits: [],
          includeInSettlement: true,
          receipt: { status: 'none', draftId: null },
          memo: '현장 결제',
          createdAt: '2026-07-23T10:00:00.000Z',
          updatedAt: '2026-07-23T10:00:00.000Z',
        },
      };
    },
  });

  assert.deepEqual(calls, ['qe_test_001']);
  assert.deepEqual(
    (await store.listQueue('trip-a')).map((item) => item.id),
    ['qe_user_b'],
  );
});

test('offline quick expense summary counts pending and failed items by day', async () => {
  const storage = new MemoryStorage();
  const store = createOfflineQuickExpenseStore(storage, { now: () => '2026-07-23T10:00:00.000Z' });
  await store.enqueue({
    id: 'qe_test_001',
    ownerUserId: 'user-a',
    tripId: 'trip-a',
    tripDayId: 'day-a',
    request: quickRequest(),
  });
  await store.enqueue({
    id: 'qe_test_002',
    ownerUserId: 'user-a',
    tripId: 'trip-a',
    tripDayId: 'day-a',
    request: quickRequest({ clientMutationId: 'qe_test_002' }),
  });
  await store.enqueue({
    id: 'qe_other_day',
    ownerUserId: 'user-a',
    tripId: 'trip-a',
    tripDayId: 'day-b',
    request: quickRequest({ clientMutationId: 'qe_other_day' }),
  });
  await store.markFailed('qe_test_002', 'failed');

  assert.deepEqual(buildOfflineQuickExpenseSyncSummary(await store.listQueue('trip-a', 'user-a'), 'day-a'), {
    pendingCount: 1,
    failedCount: 1,
  });
});

test('new offline quick expense client mutation ids are short and unique enough for API idempotency', () => {
  const first = newOfflineQuickExpenseClientMutationId();
  const second = newOfflineQuickExpenseClientMutationId();

  assert.match(first, /^qe_[a-z0-9]+_[a-z0-9]+$/);
  assert.notEqual(first, second);
  assert.ok(first.length <= 64);
});

function fullExpenseDraft(): FullExpenseDraft {
  const itinerary = { day: { id: 'd', date: '2026-01-01', dayOrder: 1, lodgingPlace: null }, items: [] };
  return {
    context: {
      status: 'success',
      tripName: '여행',
      currency: 'KRW',
      itinerary,
      itineraries: [itinerary],
      participants: [],
      mode: 'settlement',
      shouldChooseItem: false,
    },
    mutationId: 'stable',
    titleInput: '택시',
    expenseDateInput: '2026-01-02',
    amountInput: '123',
    memoInput: '야간',
    selectedItemId: null,
    selectedTripDayId: null,
    payerParticipantId: 'p',
    selectedSplitParticipantIds: ['p'],
    splitPolicy: 'manual',
    manualSplitInputs: [{ participantId: 'p', amountInput: '123' }],
    includeInSettlement: true,
    expenseCategory: 'transport',
    selectedTripPlaceId: null,
    receiptDraft: null,
  };
}

test('trip creates preserve title, business date and unattached day across restart and never use day create', async () => {
  const storage = new MemoryStorage();
  const request = { ...quickRequest(), title: '공항 버스', tripDayId: null, expenseDate: '2026-01-01', memo: '왕복' };
  const input = {
    id: 'trip-create',
    ownerUserId: 'me',
    tripId: 'trip',
    tripDayId: 'day',
    request,
    endpoint: 'trip' as const,
  };
  await createOfflineQuickExpenseStore(storage).enqueue(input);
  // Reopen an item persisted by a version without a general-create idempotency key.
  const key = [...storage.values.keys()].find((key) => key.endsWith('/' + input.id))!;
  const legacy = JSON.parse(storage.values.get(key)!);
  delete legacy.request.requestId;
  storage.values.set(key, JSON.stringify(legacy));
  const store = createOfflineQuickExpenseStore(storage);
  const createQuickExpense = async () => {
    throw new Error('unexpected day create');
  };
  await syncOfflineQuickExpenses({ store, createQuickExpense });
  assert.equal((await store.listQueue())[0].attemptCount, 0);
  let sent = 0;
  const createTripExpense = async (_trip: string, payload: typeof request) => {
    sent++;
    assert.deepEqual(payload, request);
    throw new Error('response lost');
  };
  await Promise.all([1, 2].map(() => syncOfflineQuickExpenses({ store, createQuickExpense, createTripExpense })));
  assert.equal(sent, 1);
  assert.equal((await store.listQueue())[0].deliveryUncertain, true);
  await syncOfflineQuickExpenses({ store, createQuickExpense, createTripExpense, itemId: input.id });
  assert.equal(sent, 1);
});

test('full draft survives restart independently of Today, route and account', async () => {
  const storage = new MemoryStorage();
  const scope = { ownerUserId: 'me', tripId: 't', tripDayId: 'd', route: 'settle' };
  const draft = fullExpenseDraft();
  await createOfflineQuickExpenseStore(storage).saveFullDraft(scope, draft);
  const restored = createOfflineQuickExpenseStore(storage);
  assert.deepEqual(await restored.loadFullDraft(scope), draft);
  assert.equal(await restored.loadFullDraft({ ...scope, route: 'expenses' }), null);
  assert.equal(await restored.loadFullDraft({ ...scope, ownerUserId: 'other' }), null);
  assert.equal(await restored.loadDraft('me', 't', 'd'), null);
});

test('editing and deleting failed records respect concurrent retry or deletion', async () => {
  const store = createOfflineQuickExpenseStore(new MemoryStorage());
  const input = { id: 'qe', ownerUserId: 'me', tripId: 't', tripDayId: 'd', request: quickRequest() };
  await store.enqueue(input);
  await store.markFailed(input.id, '수정 필요');
  const [failed] = await store.listQueue();
  await store.deleteFailed(failed);
  await assert.rejects(store.enqueue({ ...input, expectedFailedVersion: failed.updatedAt }));
  assert.equal(await store.claimSync(failed), false);
  assert.deepEqual(await store.listQueue(), []);
});

test('general trip expense repeats the original requestId after lost response and restart', async () => {
  const storage = new MemoryStorage();
  const id = 'general-stable';
  const request = { ...quickRequest(), title: '철도', tripDayId: null, expenseDate: '2026-04-01', memo: '왕복' };
  await createOfflineQuickExpenseStore(storage).enqueue({
    id,
    endpoint: 'trip',
    tripId: 't',
    tripDayId: 'd',
    ownerUserId: 'me',
    request,
  });
  const calls: string[] = [];
  const send = () =>
    syncOfflineQuickExpenses({
      store: createOfflineQuickExpenseStore(storage),
      tripId: 't',
      ownerUserId: 'me',
      createQuickExpense: async () => {
        throw new Error('wrong endpoint');
      },
      createTripExpense: async (_trip, payload) => {
        assert.deepEqual(payload, { ...request, requestId: id });
        calls.push(payload.requestId!);
        if (calls.length === 1) throw new Error('response lost');
        return createQuickExpenseResponse(request);
      },
    });
  assert.equal((await send()).pendingCount, 1);
  assert.equal((await send()).syncedCount, 1);
  assert.deepEqual(calls, [id, id]);
});

test('offline tab can reopen its last draft without loading trip days', async () => {
  const store = createOfflineQuickExpenseStore(new MemoryStorage());
  const scope = { ownerUserId: 'a', tripId: 't', tripDayId: 'day-3', route: 'expenses', itemId: 'item' };
  const draft = { ...fullExpenseDraft(), mutationId: 'q', amountInput: '5000' };
  await store.saveFullDraft(scope, draft);
  assert.deepEqual(await store.latestFullDraftScope('a', 't', 'expenses'), scope);
  assert.equal(await store.latestFullDraftScope('b', 't', 'expenses'), null);
  await store.clearFullDraft(scope, 'q');
  assert.equal(await store.latestFullDraftScope('a', 't', 'expenses'), null);
});

test('retry after a failed index write publishes the original full expense exactly once', async () => {
  const storage = new MemoryStorage();
  const write = storage.setItem.bind(storage);
  let failIndex = true;
  storage.setItem = async (key, value) => {
    if (failIndex && key.endsWith('/index')) {
      failIndex = false;
      throw new Error('storage full');
    }
    await write(key, value);
  };
  const store = createOfflineQuickExpenseStore(storage);
  const scope = { ownerUserId: 'me', tripId: 't', tripDayId: 'd', route: 'expenses' };
  const draft: FullExpenseDraft = { ...fullExpenseDraft(), paymentMethod: 'pay' };
  await store.saveFullDraft(scope, draft);
  const input = {
    ...scope,
    id: draft.mutationId,
    request: quickRequest({ paymentMethod: draft.paymentMethod }),
    fullEntry: { scope, draft },
  };
  await assert.rejects(store.enqueue(input));
  const reopened = createOfflineQuickExpenseStore(storage);
  const restored = await reopened.loadFullDraft(scope);
  assert.ok(restored);
  await reopened.enqueue({
    ...input,
    request: quickRequest({ paymentMethod: restored.paymentMethod }),
    fullEntry: { scope, draft: restored },
  });
  assert.deepEqual(
    (await reopened.listQueue()).map((item) => [
      item.id,
      item.request.paymentMethod,
      item.fullEntry?.draft.paymentMethod,
    ]),
    [[input.id, 'pay', 'pay']],
  );
});

test('general expense waits offline, survives session loss, supports failed edit and saves once after recovery', async () => {
  const store = createOfflineQuickExpenseStore(new MemoryStorage());
  const draft = fullExpenseDraft();
  const scope = { ownerUserId: 'me', tripId: 'trip', tripDayId: 'day', route: 'settle' };
  const request = {
    scheduleItemId: null,
    tripPlaceId: null,
    title: '택시',
    expenseDate: draft.expenseDateInput,
    tripDayId: null,
    amountMinor: 123,
    memo: '야간',
    payerParticipantId: 'p',
    splitPolicy: 'manual' as const,
    splits: [{ participantId: 'p', amountMinor: 123 }],
  };
  const input = { ...scope, id: draft.mutationId, endpoint: 'trip' as const, request, fullEntry: { scope, draft } };
  await store.saveFullDraft(scope, draft);
  await store.enqueue(input);
  const attempts: string[] = [];
  let connected = false;
  let status = 401;
  const send = (itemId?: string) =>
    syncOfflineQuickExpenses({
      store,
      tripId: scope.tripId,
      ownerUserId: scope.ownerUserId,
      itemId,
      canSend: async () => connected,
      createQuickExpense: async () => {
        throw new Error('wrong endpoint');
      },
      createTripExpense: async (_trip, payload) => {
        attempts.push(payload.requestId!);
        if (status) throw apiStatusError(status);
        assert.equal(payload.memo, '수정한 메모');
        return createQuickExpenseResponse(payload);
      },
    });
  assert.equal((await send()).pendingCount, 1);
  assert.deepEqual(attempts, []);
  connected = true;
  assert.equal((await send()).pendingCount, 1);
  status = 422;
  assert.equal((await send()).failedCount, 1);
  assert.equal((await send()).attemptedCount, 0);
  const [failed] = await store.listQueue('trip', 'me');
  assert.equal(failed.fullEntry?.draft.memoInput, draft.memoInput);
  assert.deepEqual(await store.listQueue('trip', 'other'), []);
  await store.enqueue({
    ...input,
    request: { ...request, memo: '수정한 메모' },
    expectedFailedVersion: failed.updatedAt,
  });
  await store.deleteFailed(failed);
  status = 0;
  const results = await Promise.all([send(input.id), send(input.id)]);
  assert.equal(
    results.reduce((sum, result) => sum + result.syncedCount, 0),
    1,
  );
  assert.deepEqual(attempts, [input.id, input.id, input.id]);
  assert.deepEqual(await store.listQueue(), []);
});

test('a card draft restores after restart and sends the same method on failed save and retry', async () => {
  const storage = new MemoryStorage();
  const scope = { ownerUserId: 'alice', tripId: 'tokyo', tripDayId: 'day' };
  await createOfflineQuickExpenseStore(storage).saveDraft({
    ...scope,
    amountInput: '300',
    expenseKind: 'regular',
    itemId: 'item',
    paymentMethod: 'card',
    payerParticipantId: 'me',
    splitMode: 'equal',
    splitParticipantIds: ['me'],
    memoInput: '',
    includeInSettlement: true,
  });
  const store = createOfflineQuickExpenseStore(storage);
  const draft = await store.loadDraft(scope.ownerUserId, scope.tripId, scope.tripDayId);
  assert.ok(draft);
  const result = buildCreateQuickExpenseRequest({
    amountInput: draft.amountInput,
    currency: 'JPY',
    scheduleItemId: draft.itemId,
    paymentMethod: draft.paymentMethod,
    payerParticipantId: draft.payerParticipantId,
    splitPolicy: draft.splitMode,
    participantIds: draft.splitParticipantIds,
    manualSplitInputs: [],
  });
  assert.ok(result.ok);
  await store.enqueue({ ...scope, id: 'retry-card', request: result.request });
  const methods = [];
  for (const fail of [true, false]) {
    const outcome = await syncOfflineQuickExpenses({
      ...scope,
      store: createOfflineQuickExpenseStore(storage),
      createQuickExpense: async (_trip, _day, request) => {
        methods.push(request.paymentMethod);
        if (fail) throw apiStatusError(503);
        return createQuickExpenseResponse(request);
      },
    });
    assert.equal(fail ? outcome.pendingCount : outcome.syncedCount, 1);
  }
  assert.deepEqual(methods, ['card', 'card']);
  assert.deepEqual(await store.listQueue(), []);
});

test('trip creation and editing send the selected method for equal and manual splits', () => {
  for (const splitPolicy of ['equal', 'manual'] as const) {
    const fields = {
      amountInput: '100',
      currency: 'KRW' as const,
      splitPolicy,
      participantIds: ['me'],
      manualSplitInputs: [{ participantId: 'me', amountInput: '100' }],
      payerParticipantId: 'me',
      memoInput: '',
      scheduleItemId: null,
      selectedTripDayId: null,
      expenseDate: '2026-07-23',
      titleInput: '버스',
    };
    for (const build of [buildCreateTripExpenseRequest, buildUpdateExpenseRequest]) {
      for (const paymentMethod of ['cash', 'card', 'pay', undefined] as const) {
        const result = build({ ...fields, paymentMethod });
        assert.ok(result.ok);
        assert.equal(result.request.paymentMethod, paymentMethod);
        assert.equal('paymentMethod' in result.request, paymentMethod !== undefined);
      }
    }
  }
});
