import { useCallback, useRef, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ApiError, EventsService, type HomeOuting } from '@i-um/api-contract';
import { MobileAuthError, runAuthenticatedRequest } from '../lib/auth/client';
import { clearStoredSession, readStoredSession } from '../lib/auth/session';
import { BrandStamp, EmptyState, ErrorState, ScreenBackground, SkeletonCard, theme } from '../lib/design';
import { ScheduleAlbum } from '../lib/home-ui/ScheduleAlbum';
import { SettlementInbox } from '../lib/home-ui/SettlementInbox';
import { BottomMenu } from '../lib/navigation/BottomMenu';
import { getRootScreenContentTopPadding } from '../lib/navigation/root-screen-layout';
import { registerDeviceForPushNotifications } from '../lib/notifications/runtime';
import {
  buildHomeRootRefreshFailureViewModel,
  buildHomeRootRefreshStartViewModel,
  buildHomeRootViewModel,
  type HomeRootViewModel,
} from '../lib/trips/home';
import { consumeExplicitHomeIntent } from '../lib/trips/home-intent';
import { localDateString } from '../lib/trips/status';
import { listMyTrips } from '../lib/trips/trip-api';

export default function HomeScreen() {
  const insets = useSafeAreaInsets();
  const explicit = useRef(false);
  const registered = useRef(false);
  const [outings, setOutings] = useState<HomeOuting[]>([]);
  const [state, setState] = useState<HomeRootViewModel>(() => buildHomeRootViewModel({ status: 'loading' }));
  const load = useCallback(async () => {
    if (consumeExplicitHomeIntent()) explicit.current = true;
    const explicitHomeIntent = explicit.current;
    setState((current) => buildHomeRootRefreshStartViewModel(current, explicitHomeIntent));
    const login = (message?: string) => {
      explicit.current = false;
      registered.current = false;
      setOutings([]);
      setState(buildHomeRootViewModel({ status: 'needsLogin', message }));
    };
    try {
      const stored = await readStoredSession();
      if (stored.status === 'missing' || stored.status === 'corrupt') {
        login(stored.status === 'corrupt' ? '다시 로그인해주세요.' : undefined);
        return;
      }
      if (!registered.current) {
        registered.current = true;
        void registerDeviceForPushNotifications();
      }
      const [t, o] = await Promise.all([
        listMyTrips(),
        runAuthenticatedRequest(() => EventsService.listMyUpcomingOutings(localDateString())),
      ]);
      setOutings(o);
      setState(buildHomeRootViewModel({ explicitHomeIntent, status: 'ready', trips: t.trips }));
    } catch (e) {
      if (
        (e instanceof MobileAuthError && (e.code === 'UNAUTHORIZED' || e.code === 'INVALID_REFRESH_TOKEN')) ||
        (e instanceof ApiError && e.status === 401)
      ) {
        await clearStoredSession();
        login('다시 로그인해주세요.');
        return;
      }
      setState((current) => buildHomeRootRefreshFailureViewModel(current, explicitHomeIntent));
    }
  }, []);
  useFocusEffect(
    useCallback(() => {
      void load();
      return () => {
        explicit.current = false;
      };
    }, [load]),
  );
  return (
    <ScreenBackground>
      <ScrollView contentContainerStyle={[styles.content, { paddingTop: getRootScreenContentTopPadding(insets.top) }]}>
        <View style={styles.column}>
          <BrandStamp size="md" style={{ minHeight: theme.layout.tapMin }} />
          {state.status === 'home' ? (
            <>
              <ScheduleAlbum home={state.home} outings={outings} />
              <SettlementInbox />
            </>
          ) : null}
          {state.status === 'loading' ? <SkeletonCard title={state.title} body={state.helper} /> : null}
          {state.status === 'needsLogin' ? (
            <EmptyState
              title={state.title}
              body={state.helper}
              action={{ label: '로그인하기', variant: 'primary', onPress: () => router.replace(state.loginPath) }}
            />
          ) : null}
          {state.status === 'homeError' || state.status === 'rootError' ? (
            <ErrorState
              title={state.title}
              body={state.helper}
              action={{ label: state.retryLabel, onPress: () => void load() }}
            />
          ) : null}
          {state.showBottomMenu ? <BottomMenu selected="home" textOnly /> : null}
        </View>
      </ScrollView>
    </ScreenBackground>
  );
}
const styles = StyleSheet.create({
  content: { alignItems: 'center', paddingHorizontal: theme.space[5] },
  column: { width: '100%', maxWidth: theme.layout.cardMaxW, gap: theme.space[4] },
});
