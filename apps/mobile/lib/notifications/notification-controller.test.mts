import assert from 'node:assert/strict';
import test from 'node:test';
import type { ListNotificationsResponse, UserNotificationListItem } from '@i-um/api-contract';
import { createNotificationController } from './notification-controller';
import { buildNotificationsViewModel, getNotificationReadLabel } from './notifications-view-model';

const row: UserNotificationListItem = {
  id: 'a',
  eventType: 'expense.created',
  title: '지출',
  body: '식사',
  actionPath: '/trips/a/settle',
  snapshot: {},
  createdAt: '2026-07-19T10:00:00Z',
  readAt: null,
};
const page: ListNotificationsResponse = { notifications: [row], nextCursor: 'next' };
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
function setup(list: (cursor?: string) => Promise<ListNotificationsResponse>, markRead = async (_id: string) => {}) {
  const navigated: string[] = [];
  const controller = createNotificationController({
    list,
    markRead,
    isAuthFailure: (error) => error === 'auth',
    navigate: (route) => navigated.push(String(route)),
    now: () => '2026-07-20T00:00:00Z',
  });
  return { controller, navigated };
}

test('Given loaded rows, When refresh or pagination fails, Then keep data/cursor and expose retry', async () => {
  let fail = false;
  const { controller } = setup(async () => {
    if (fail) throw Error('offline');
    return page;
  });
  await controller.load();
  fail = true;
  await controller.load(true);
  let state = controller.getSnapshot();
  assert.equal(state.status, 'ready');
  if (state.status !== 'ready') return;
  assert.deepEqual(state.notifications, [row]);
  assert.equal(state.nextCursor, 'next');
  assert.ok(state.refreshError);
  assert.equal(state.refreshing, false);
  await controller.loadMore();
  state = controller.getSnapshot();
  assert.equal(state.status, 'ready');
  if (state.status !== 'ready') return;
  assert.ok(state.loadMoreError);
  assert.equal(state.nextCursor, 'next');
  fail = false;
  await controller.loadMore();
  state = controller.getSnapshot();
  if (state.status !== 'ready') return;
  assert.equal(state.loadMoreError, null);
  assert.equal(state.notifications.length, 1, 'deduplicate overlapping pages');
});

test('Given protected rows, When pagination returns auth failure, Then clear rows', async () => {
  const { controller } = setup(async (cursor) => {
    if (cursor) throw 'auth';
    return page;
  });
  await controller.load();
  await controller.loadMore();
  assert.deepEqual(controller.getSnapshot(), { status: 'auth' });
});

test('Given stale pagination, When refresh wins, Then old page cannot overwrite the new list', async () => {
  const pending = deferred<ListNotificationsResponse>();
  let first = true;
  const { controller } = setup(async (cursor) => {
    if (cursor) return pending.promise;
    if (first) {
      first = false;
      return page;
    }
    return { notifications: [], nextCursor: null };
  });
  await controller.load();
  const more = controller.loadMore();
  await controller.load(true);
  pending.resolve(page);
  await more;
  const state = controller.getSnapshot();
  assert.equal(state.status, 'ready');
  if (state.status === 'ready') assert.deepEqual(state.notifications, []);
});

test('Given pending read sync, When tapped twice, Then navigate immediately once and catch failure', async () => {
  const pending = deferred<void>();
  let reads = 0;
  const { controller, navigated } = setup(
    async () => page,
    async () => {
      reads++;
      return pending.promise;
    },
  );
  await controller.load();
  const notification = { id: 'a', actionRoute: '/trips/a/settle' as const };
  const read = controller.open(notification);
  await controller.open(notification);
  assert.deepEqual(navigated, ['/trips/a/settle']);
  assert.equal(reads, 1);
  pending.reject(Error('offline'));
  await read;
  const state = controller.getSnapshot();
  if (state.status === 'ready') assert.equal(state.notifications[0].readAt, null);
  controller.resetNavigation();
});

test('Given read sync is still pending, When returning to the list, Then navigation is available without a duplicate receipt', async () => {
  const pending = deferred<void>();
  let reads = 0;
  const { controller, navigated } = setup(
    async () => page,
    async () => {
      reads++;
      return pending.promise;
    },
  );
  await controller.load();
  const notification = { id: 'a', actionRoute: '/trips/a/settle' as const };
  const first = controller.open(notification);
  controller.resetNavigation();
  await controller.open(notification);
  assert.equal(navigated.length, 2);
  assert.equal(reads, 1);
  pending.resolve();
  await first;
});

test('Given the screen leaves during loading, When the response arrives, Then ignore stale completion', async () => {
  const pending = deferred<ListNotificationsResponse>();
  const { controller } = setup(() => pending.promise);
  const load = controller.load();
  controller.cancelLoads();
  pending.resolve(page);
  await load;
  assert.deepEqual(controller.getSnapshot(), { status: 'loading' });
});

test('Given the first request fails, When retry succeeds, Then replace error with loaded rows', async () => {
  let fail = true;
  const { controller } = setup(async () => {
    if (fail) throw Error('offline');
    return page;
  });
  await controller.load();
  assert.deepEqual(controller.getSnapshot(), { status: 'error' });
  fail = false;
  await controller.load();
  assert.equal(controller.getSnapshot().status, 'ready');
});

test('Given refresh overlaps a successful read, When the old unread response arrives last, Then preserve read status', async () => {
  const receipt = deferred<void>();
  const refresh = deferred<ListNotificationsResponse>();
  let first = true;
  const { controller } = setup(
    async () => {
      if (first) {
        first = false;
        return page;
      }
      return refresh.promise;
    },
    () => receipt.promise,
  );
  await controller.load();
  const read = controller.open({ id: 'a', actionRoute: '/trips/a/settle' });
  controller.resetNavigation();
  const load = controller.load();
  receipt.resolve();
  await read;
  refresh.resolve(page);
  await load;
  const state = controller.getSnapshot();
  assert.equal(state.status, 'ready');
  if (state.status === 'ready') assert.equal(state.notifications[0].readAt, '2026-07-20T00:00:00Z');
});

test('Given refresh overlaps a failed read, When the unread response arrives, Then do not invent read status', async () => {
  const receipt = deferred<void>();
  const refresh = deferred<ListNotificationsResponse>();
  let first = true;
  const { controller } = setup(
    async () => {
      if (first) {
        first = false;
        return page;
      }
      return refresh.promise;
    },
    () => receipt.promise,
  );
  await controller.load();
  const read = controller.open({ id: 'a', actionRoute: '/trips/a/settle' });
  controller.resetNavigation();
  const load = controller.load();
  receipt.reject(Error('offline'));
  await read;
  refresh.resolve(page);
  await load;
  const state = controller.getSnapshot();
  assert.equal(state.status, 'ready');
  if (state.status === 'ready') assert.equal(state.notifications[0].readAt, null);
});

test('Given a successful read, When sync completes, Then update the read timestamp', async () => {
  const { controller } = setup(async () => page);
  await controller.load();
  await controller.open({ id: 'a', actionRoute: null });
  const state = controller.getSnapshot();
  if (state.status === 'ready') assert.equal(state.notifications[0].readAt, '2026-07-20T00:00:00Z');
  else assert.fail('expected ready');
});

test('Given two destinationless rows, When B fails and retries, Then A stays busy until its own receipt', async () => {
  const a = deferred<void>();
  const b = deferred<void>();
  const retry = deferred<void>();
  const receipts = [a, b, retry];
  const { controller, navigated } = setup(
    async () => ({ notifications: ['a', 'b'].map((id) => ({ ...row, id, actionPath: '' })), nextCursor: null }),
    async () => receipts.shift()!.promise,
  );
  const snapshot = () => {
    const state = controller.getSnapshot();
    assert.equal(state.status, 'ready');
    return state;
  };
  const labels = () => {
    const { notifications, pendingReadIds } = snapshot();
    const model = buildNotificationsViewModel(notifications);
    assert.equal(model.status, 'ready');
    return model.rows.map((row) => getNotificationReadLabel(row, pendingReadIds.includes(row.id)));
  };
  await controller.load();
  const readA = controller.open({ id: 'a', actionRoute: null });
  const openB = () => controller.open({ id: 'b', actionRoute: null });
  const readB = openB();
  assert.deepEqual(labels(), ['읽음 처리 중', '읽음 처리 중']);
  assert.deepEqual(snapshot().pendingReadIds, ['a', 'b']);
  b.reject(Error('offline'));
  await readB;
  assert.deepEqual(labels(), ['읽음 처리 중', '안 읽음']);
  await controller.load(true);
  assert.deepEqual(snapshot().pendingReadIds, ['a']);
  assert.deepEqual(snapshot().failedReadIds, ['b']);
  assert.equal(snapshot().notifications[1].readAt, null);
  const retryB = openB();
  assert.deepEqual(labels(), ['읽음 처리 중', '읽음 처리 중']);
  assert.deepEqual(snapshot().failedReadIds, []);
  retry.resolve();
  await retryB;
  assert.deepEqual(labels(), ['읽음 처리 중', '읽음']);
  assert.ok(snapshot().notifications[1].readAt);
  assert.deepEqual(snapshot().pendingReadIds, ['a']);
  a.resolve();
  await readA;
  assert.deepEqual(labels(), ['읽음', '읽음']);
  assert.deepEqual(snapshot().pendingReadIds, []);
  assert.deepEqual(navigated, []);
});
