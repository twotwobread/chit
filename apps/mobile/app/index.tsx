import { useCallback, useRef, useState } from 'react';
import { ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ApiError, EventsService, type MeetingListItem, type HomeOuting } from '@i-um/api-contract';
import { MobileAuthError, runAuthenticatedRequest } from '../lib/auth/client';
import { clearStoredSession, readStoredSession } from '../lib/auth/session';
import { BrandStamp, InlineAction, EmptyState, ErrorState, ScreenBackground, SkeletonCard, theme } from '../lib/design';
import { HomeEndPull } from '../lib/home-ui/HomeEndPull';
import { dockClearance } from '../lib/navigation/floating-dock-layout';
import { ScheduleAlbum } from '../lib/home-ui/ScheduleAlbum';
import { HomeMeetings } from '../lib/home-ui/HomeMeetings';
import { CreationSheet, type SheetLaunch } from '../lib/home-ui/CreationSheet';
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
  const { width, height, fontScale } = useWindowDimensions();
  const landscape = width > height;
  // Allow scrolling only when accessibility text or an unusually short window needs it.
  const needsScroll = fontScale > 1.45 || height < 320;
  const explicit = useRef(false);
  const registered = useRef(false);
  const [launch, setLaunch] = useState<SheetLaunch | null>(null),
    [sheetRows, setSheetRows] = useState<MeetingListItem[]>([]),
    [revision, setRevision] = useState(0),
    [created, setCreated] = useState('');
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
  const Body = needsScroll ? ScrollView : View;
  const contentStyle = [
    styles.content,
    {
      paddingBottom: dockClearance(insets.bottom),
      paddingTop: Math.min(getRootScreenContentTopPadding(insets.top), insets.top + theme.space[3]),
    },
  ];
  return (
    <ScreenBackground>
      <Body {...(needsScroll ? { contentContainerStyle: contentStyle } : { style: contentStyle })}>
        <View style={[styles.column, needsScroll && { minHeight: 600 * fontScale }]}>
          <BrandStamp size="md" style={{ minHeight: theme.layout.tapMin }} />
          {state.status === 'home' ? (
            <HomeEndPull enabled={!needsScroll}>
              <View style={[styles.panels, landscape && { flexDirection: 'row' }]}>
                <ScheduleAlbum
                  home={state.home}
                  outings={outings}
                  bleed={!landscape}
                  onCreate={() => setLaunch({ type: 'choose' })}
                  createdKey={created}
                />
                <HomeMeetings
                  revision={revision}
                  open={(s, rows) => {
                    setLaunch(s);
                    setSheetRows(rows ?? []);
                  }}
                />
              </View>
            </HomeEndPull>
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
            <>
              <ErrorState
                title={state.title}
                body={state.helper}
                action={{ label: state.retryLabel, onPress: () => void load() }}
              />
              <InlineAction label="기기에 보관한 영수증 열기" onPress={() => router.push('/receipt-review')} />
            </>
          ) : null}
        </View>
      </Body>
      {launch && (
        <CreationSheet
          launch={launch}
          meetings={sheetRows}
          onClose={() => setLaunch(null)}
          onCreated={(key) => {
            setLaunch(null);
            if (key) {
              setCreated(key);
              void load();
            } else setRevision((n) => n + 1);
          }}
        />
      )}
    </ScreenBackground>
  );
}
const styles = StyleSheet.create({
  content: { flexGrow: 1, alignItems: 'center', paddingHorizontal: theme.space[5], paddingBottom: theme.space[3] },
  column: { flex: 1, width: '100%', gap: theme.space[2] },
  panels: { flex: 1, gap: theme.space[3] },
});
