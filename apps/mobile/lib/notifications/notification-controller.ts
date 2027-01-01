import type { Href } from 'expo-router';
import type { ListNotificationsResponse, UserNotificationListItem } from '@i-um/api-contract';

export type NotificationScreenState =
  | { status: 'loading' | 'auth' | 'error' }
  | {
      status: 'ready';
      notifications: UserNotificationListItem[];
      nextCursor: string | null;
      refreshing: boolean;
      loadingMore: boolean;
      refreshError: string | null;
      loadMoreError: string | null;
      pendingReadIds: readonly string[];
      failedReadIds: readonly string[];
    };

/** Native-independent orchestration: preserve readable data on transient failures. */
export function createNotificationController(deps: {
  list: (cursor?: string) => Promise<ListNotificationsResponse>;
  markRead: (id: string) => Promise<void>;
  navigate: (route: Href) => void;
  isAuthFailure: (error: unknown) => boolean;
  now: () => string;
}) {
  let state: NotificationScreenState = { status: 'loading' };
  let generation = 0;
  let navigationLocked = false;
  const reading = new Set<string>();
  const listeners = new Set<() => void>();
  const set = (next: NotificationScreenState) => {
    state = next;
    listeners.forEach((listener) => listener());
  };
  const fail = (error: unknown, kind: 'refresh' | 'more') => {
    if (deps.isAuthFailure(error)) {
      generation++;
      set({ status: 'auth' });
    } else if (state.status === 'ready') {
      set({
        ...state,
        refreshing: false,
        loadingMore: false,
        ...(kind === 'more'
          ? { loadMoreError: '추가 알림을 불러오지 못했어요. 다시 시도해주세요.' }
          : { refreshError: '새 소식을 불러오지 못했어요. 기존 알림은 계속 볼 수 있어요.' }),
      });
    } else {
      set({ status: 'error' });
    }
  };

  return {
    getSnapshot: () => state,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    resetNavigation: () => {
      navigationLocked = false;
    },
    cancelLoads: () => {
      generation++;
    },
    async load(_refreshing = false) {
      const request = ++generation;
      set(
        state.status === 'ready'
          ? { ...state, refreshing: true, loadingMore: false, refreshError: null, loadMoreError: null }
          : { status: 'loading' },
      );
      try {
        const response = await deps.list();
        if (request !== generation) return;
        // A read receipt can succeed after this list request captured an unread row.
        // Read state is monotonic: keep confirmed reads, never pending/failed ones.
        const confirmedReads = new Map(
          state.status === 'ready'
            ? state.notifications
                .filter((notification) => notification.readAt)
                .map((notification) => [notification.id, notification.readAt])
            : [],
        );
        set({
          status: 'ready',
          notifications: response.notifications.map((notification) => ({
            ...notification,
            readAt: notification.readAt ?? confirmedReads.get(notification.id) ?? null,
          })),
          nextCursor: response.nextCursor ?? null,
          refreshing: false,
          loadingMore: false,
          refreshError: null,
          loadMoreError: null,
          pendingReadIds: [...reading],
          failedReadIds: state.status === 'ready' ? state.failedReadIds : [],
        });
      } catch (error) {
        if (request === generation) fail(error, 'refresh');
      }
    },
    async loadMore() {
      if (state.status !== 'ready' || !state.nextCursor || state.loadingMore || state.refreshing) return;
      const cursor = state.nextCursor;
      const request = generation;
      set({ ...state, loadingMore: true, loadMoreError: null });
      try {
        const response = await deps.list(cursor);
        if (request !== generation || state.status !== 'ready') return;
        const existing = new Set(state.notifications.map((notification) => notification.id));
        set({
          ...state,
          notifications: [
            ...state.notifications,
            ...response.notifications.filter((notification) => !existing.has(notification.id)),
          ],
          nextCursor: response.nextCursor ?? null,
          loadingMore: false,
        });
      } catch (error) {
        if (request === generation) fail(error, 'more');
      }
    },
    async open(row: { id: string; actionRoute: Href | null }) {
      if (navigationLocked || state.status !== 'ready') return;
      navigationLocked = Boolean(row.actionRoute);
      // Navigation is not contingent on the read receipt reaching the server.
      if (row.actionRoute) deps.navigate(row.actionRoute);
      if (reading.has(row.id)) return;
      reading.add(row.id);
      set({ ...state, pendingReadIds: [...reading], failedReadIds: state.failedReadIds.filter((id) => id !== row.id) });
      try {
        await deps.markRead(row.id);
        if (state.status === 'ready') {
          set({
            ...state,
            notifications: state.notifications.map((notification) =>
              notification.id === row.id && !notification.readAt
                ? { ...notification, readAt: deps.now() }
                : notification,
            ),
          });
        }
      } catch (error) {
        // Read receipts are best effort. Keep unread state for a later retry.
        if (deps.isAuthFailure(error)) {
          generation++;
          set({ status: 'auth' });
        } else if (!row.actionRoute && state.status === 'ready') {
          set({ ...state, failedReadIds: [...state.failedReadIds, row.id] });
        }
      } finally {
        reading.delete(row.id);
        if (state.status === 'ready') set({ ...state, pendingReadIds: [...reading] });
      }
    },
  };
}
