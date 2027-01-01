import { useCallback, useMemo, useState, useSyncExternalStore } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ApiError, type UserNotificationListItem } from '@i-um/api-contract';

import { MobileAuthError } from '../lib/auth/client';
import { EmptyState, ErrorState, ScreenBackground, SecondaryButton, SkeletonCard, theme } from '../lib/design';
import { getRootScreenContentTopPadding } from '../lib/navigation/root-screen-layout';
import { listNotifications, markNotificationRead } from '../lib/notifications/api';
import { createNotificationController } from '../lib/notifications/notification-controller';
import {
  buildNotificationsViewModel,
  filterNotificationRows,
  getNotificationReadLabel,
  type NotificationRowViewModel,
} from '../lib/notifications/notifications-view-model';

export default function NotificationsScreen() {
  const insets = useSafeAreaInsets();
  const controller = useMemo(
    () =>
      createNotificationController({
        list: (cursor) => listNotifications(20, cursor),
        markRead: markNotificationRead,
        navigate: (route) => router.push(route),
        isAuthFailure,
        now: () => new Date().toISOString(),
      }),
    [],
  );
  const state = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);

  useFocusEffect(
    useCallback(() => {
      controller.resetNavigation();
      void controller.load();
      return controller.cancelLoads;
    }, [controller]),
  );

  return (
    <ScreenBackground style={styles.screen}>
      <ScrollView
        contentContainerStyle={[styles.content, { paddingTop: getRootScreenContentTopPadding(insets.top) }]}
        refreshControl={
          state.status === 'ready' ? (
            <RefreshControl
              onRefresh={() => void controller.load(true)}
              refreshing={state.refreshing}
              tintColor={theme.color.primary}
            />
          ) : undefined
        }
        style={styles.scroll}
      >
        <View style={styles.header}>
          <Pressable
            accessibilityRole="button"
            onPress={() => (router.canGoBack() ? router.back() : router.replace('/mypage'))}
            style={styles.back}
          >
            <Text style={styles.notificationAction}>마이페이지로</Text>
          </Pressable>
          <Text accessibilityRole="header" style={styles.title}>
            알림
          </Text>
          <Text style={styles.subtitle}>여행 지출과 정산 소식을 모아볼 수 있어요.</Text>
        </View>

        {state.status === 'loading' ? <SkeletonCard title="알림을 불러오는 중..." /> : null}

        {state.status === 'auth' ? (
          <ErrorState
            action={{ label: '로그인하기', onPress: () => router.replace('/login'), variant: 'primary' }}
            body="알림을 보려면 로그인이 필요해요."
            title="다시 로그인해주세요."
          />
        ) : null}

        {state.status === 'error' ? (
          <ErrorState
            action={{ label: '다시 시도', onPress: () => void controller.load() }}
            body="잠시 후 다시 시도해주세요."
            title="알림을 불러오지 못했어요."
          />
        ) : null}

        {state.status === 'ready' && state.refreshError ? (
          <ErrorState
            action={{ label: '다시 시도', onPress: () => void controller.load(true) }}
            body={state.refreshError}
            title="새 소식을 확인하지 못했어요."
          />
        ) : null}

        {state.status === 'ready' ? (
          <NotificationsContent
            loadingMore={state.loadingMore}
            loadMoreError={state.loadMoreError}
            refreshing={state.refreshing}
            nextCursor={state.nextCursor}
            notifications={state.notifications}
            onLoadMore={() => void controller.loadMore()}
            onPressNotification={(row) => void controller.open(row)}
            pendingReadIds={state.pendingReadIds}
            failedReadIds={state.failedReadIds}
          />
        ) : null}
      </ScrollView>
    </ScreenBackground>
  );
}

function NotificationsContent({
  loadingMore,
  loadMoreError,
  refreshing,
  nextCursor,
  notifications,
  onLoadMore,
  onPressNotification,
  pendingReadIds,
  failedReadIds,
}: {
  loadingMore: boolean;
  loadMoreError: string | null;
  refreshing: boolean;
  nextCursor: string | null;
  notifications: UserNotificationListItem[];
  onLoadMore: () => void;
  onPressNotification: (row: NotificationRowViewModel) => void;
  pendingReadIds: readonly string[];
  failedReadIds: readonly string[];
}) {
  const [unreadOnly, setUnreadOnly] = useState(false);
  const viewModel = buildNotificationsViewModel(notifications);

  if (viewModel.status === 'empty') {
    return <EmptyState body={viewModel.helper} title={viewModel.emptyTitle} />;
  }

  const { rows, unread } = filterNotificationRows(viewModel.rows, unreadOnly);
  return (
    <>
      <View style={styles.filters}>
        {[false, true].map((only) => (
          <Pressable
            key={String(only)}
            accessibilityRole="button"
            accessibilityState={{ selected: only === unreadOnly }}
            onPress={() => setUnreadOnly(only)}
            style={[styles.filter, only === unreadOnly && styles.selected]}
          >
            <Text style={{ color: only === unreadOnly ? theme.color.surface : theme.color.textBody }}>
              {only ? `안 읽음${nextCursor ? '' : ` ${unread}`}` : '전체'}
            </Text>
          </Pressable>
        ))}
      </View>
      {unreadOnly && !rows.length && (
        <EmptyState
          title={nextCursor ? '불러온 목록에 안 읽은 알림이 없어요.' : '안 읽은 알림이 없어요.'}
          body={nextCursor ? '더 보기를 눌러 이전 알림도 확인해요.' : '전체 목록에서 이전 소식을 다시 볼 수 있어요.'}
          action={{ label: '전체 알림 보기', onPress: () => setUnreadOnly(false) }}
        />
      )}
      <View style={styles.list}>
        {rows.map((row, index) => {
          const busy = pendingReadIds.includes(row.id);
          const disabled = busy && !row.actionRoute;
          const retryHint =
            !row.actionRoute && !row.read && failedReadIds.includes(row.id)
              ? '읽음으로 표시하지 못했어요. 이 알림을 다시 눌러주세요.'
              : undefined;
          return (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${row.read ? '읽은 알림' : '읽지 않은 알림'}. ${row.title}. ${row.body}. ${row.createdAtLabel}`}
              accessibilityHint={retryHint}
              accessibilityState={{ busy, disabled }}
              disabled={disabled}
              key={row.id}
              onPress={() => onPressNotification(row)}
              style={({ pressed }) => [
                styles.notificationRow,
                index === 0 ? styles.notificationRowFirst : null,
                pressed ? styles.notificationRowPressed : null,
              ]}
            >
              <View style={styles.notificationBody}>
                <View style={styles.notificationHeader}>
                  <Text style={styles.notificationDate}>지출 · {getNotificationReadLabel(row, busy)}</Text>
                  <Text style={styles.notificationDate}>{row.createdAtLabel}</Text>
                </View>
                <Text style={[styles.notificationTitle, row.read ? styles.notificationTitleRead : null]}>
                  {row.title}
                </Text>

                <Text style={styles.notificationText}>{row.body}</Text>
                {retryHint ? (
                  <Text accessibilityLiveRegion="polite" style={styles.errorTitle}>
                    {retryHint}
                  </Text>
                ) : null}
                {row.actionRoute ? <Text style={styles.notificationAction}>지출 내역 보기</Text> : null}
              </View>
            </Pressable>
          );
        })}
        {nextCursor ? (
          <View style={styles.loadMoreRow}>
            {loadMoreError ? (
              <Text accessibilityLiveRegion="polite" style={styles.errorTitle}>
                {loadMoreError}
              </Text>
            ) : null}
            <SecondaryButton
              disabled={loadingMore || refreshing}
              label={loadingMore ? '불러오는 중...' : loadMoreError ? '다시 시도' : '더 보기'}
              onPress={onLoadMore}
            />
          </View>
        ) : null}
      </View>
    </>
  );
}

function isAuthFailure(error: unknown): boolean {
  return error instanceof MobileAuthError || (error instanceof ApiError && error.status === 401);
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  scroll: {
    flex: 1,
  },
  content: {
    gap: theme.space[4],
    paddingBottom: 120,
    paddingHorizontal: theme.space[5],
  },
  header: {
    gap: theme.space[1],
  },
  title: {
    color: theme.color.textOnShell,
    fontFamily: theme.font.family.bold,
    fontSize: theme.font.size.title,
    fontWeight: theme.font.weight.bold,
  },
  subtitle: {
    color: theme.color.textOnShellMuted,
    fontFamily: theme.font.family.regular,
    fontSize: theme.font.size.body,
    lineHeight: 22,
  },
  stateTitle: {
    color: theme.color.textStrong,
    fontFamily: theme.font.family.bold,
    fontSize: theme.font.size.subhead,
    fontWeight: theme.font.weight.bold,
  },
  errorTitle: {
    color: theme.color.danger,
    fontFamily: theme.font.family.bold,
    fontSize: theme.font.size.subhead,
    fontWeight: theme.font.weight.bold,
  },
  message: {
    color: theme.color.textMuted,
    fontFamily: theme.font.family.regular,
    fontSize: theme.font.size.body,
    lineHeight: 22,
  },
  list: {
    backgroundColor: theme.color.surface,
    borderColor: theme.color.borderSubtle,
    borderRadius: theme.radius.xl,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  notificationRow: {
    borderTopColor: theme.color.borderSubtle,
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: theme.space[3],
    paddingHorizontal: theme.space[4],
    paddingVertical: theme.space[4],
  },
  notificationRowFirst: {
    borderTopWidth: 0,
  },
  notificationRowPressed: {
    backgroundColor: theme.color.surfaceSunken,
  },
  loadMoreRow: {
    paddingHorizontal: theme.space[4],
    paddingVertical: theme.space[4],
  },
  back: { minHeight: theme.layout.tapMin, justifyContent: 'center', alignSelf: 'flex-start' },
  filters: { flexDirection: 'row', gap: theme.space[2] },
  filter: {
    minHeight: theme.layout.tapMin,
    paddingHorizontal: theme.space[5],
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: theme.radius.pill,
  },
  selected: { backgroundColor: theme.color.textStrong },
  notificationBody: {
    flex: 1,
    gap: theme.space[2],
  },
  notificationHeader: {
    alignItems: 'flex-start',
    flexDirection: 'row',
    gap: theme.space[3],
    justifyContent: 'space-between',
  },
  notificationTitle: {
    color: theme.color.textStrong,
    fontFamily: theme.font.family.bold,
    fontSize: theme.font.size.body,
    fontWeight: theme.font.weight.bold,
    lineHeight: 22,
  },
  notificationTitleRead: {
    color: theme.color.textBody,
    fontFamily: theme.font.family.semibold,
    fontWeight: theme.font.weight.semibold,
  },
  notificationDate: {
    color: theme.color.textMuted,
    fontFamily: theme.font.family.regular,
    fontSize: theme.font.size.micro,
  },
  notificationText: {
    color: theme.color.textBody,
    fontFamily: theme.font.family.regular,
    fontSize: theme.font.size.caption,
    lineHeight: 20,
  },
  notificationAction: {
    color: theme.color.textLink,
    fontFamily: theme.font.family.semibold,
    fontSize: theme.font.size.caption,
    fontWeight: theme.font.weight.semibold,
  },
});
