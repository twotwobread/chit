import { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Bell, Info, UserRound } from 'lucide-react-native';
import { EmptyState, ErrorState, ScreenBackground, SkeletonCard } from '../lib/design';
import { dockClearance } from '../lib/navigation/floating-dock-layout';
import { getRootScreenContentTopPadding } from '../lib/navigation/root-screen-layout';
import { AppInfoLegalRows, MyTripsSection } from '../lib/trip-ui/MyPageParts';
import {
  IconTile,
  iconTileColor,
  V3_ICON_SIZE,
  V3Card,
  V3ListRow,
  V3SectionHeader,
  V3Title,
} from '../lib/trip-ui/SecondaryScreenRows';
import { styles } from '../lib/trip-ui/MyPageStyles';
import { useMyPageController } from '../lib/trip-ui/useMyPageController';
import { WishlistNotes } from '../lib/trip-ui/WishlistNotes';

export default function MyPageScreen() {
  const insets = useSafeAreaInsets();
  const [appInfo, setAppInfo] = useState(false);
  const { legalLinkState, load, loadTrips, openLegalLinkRow, state, tripState } = useMyPageController();
  return (
    <ScreenBackground>
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingTop: getRootScreenContentTopPadding(insets.top), paddingBottom: dockClearance(insets.bottom) },
        ]}
      >
        <View style={styles.column}>
          <V3Title>마이페이지</V3Title>
          {state.status === 'loading' && <SkeletonCard title="마이페이지를 불러오는 중..." />}
          {state.status === 'needsLogin' && (
            <EmptyState
              action={{ label: '로그인하기', onPress: () => router.replace('/login'), variant: 'primary' }}
              body={state.message ?? '로그인이 필요합니다.'}
              title="마이페이지를 보려면 로그인해주세요."
            />
          )}
          {state.status === 'error' && (
            <ErrorState
              action={{ label: '다시 시도', onPress: load }}
              body="다시 시도해주세요."
              title="마이페이지를 불러올 수 없어요."
            />
          )}
          {state.status === 'ready' && (
            <>
              <V3Card>
                <V3ListRow
                  accessibilityHint="계정 관리 화면으로 이동해요."
                  disclosure="navigate"
                  icon={
                    <IconTile>
                      <UserRound color={iconTileColor('coral')} size={V3_ICON_SIZE} strokeWidth={2} />
                    </IconTile>
                  }
                  label={state.me.user.displayName.trim() || '이름 없음'}
                  caption="계정 관리"
                  onPress={() => router.push('/account')}
                />
              </V3Card>
              <MyTripsSection state={tripState} onRetry={loadTrips} />
              <WishlistNotes mode="manage" />
              <V3SectionHeader title="설정" />
              <V3Card>
                <V3ListRow
                  disclosure="navigate"
                  icon={
                    <IconTile tone="gold">
                      <Bell color={iconTileColor('gold')} size={V3_ICON_SIZE} strokeWidth={2} />
                    </IconTile>
                  }
                  label="알림"
                  onPress={() => router.push('/notifications')}
                />
                <V3ListRow
                  disclosure={appInfo ? 'collapse' : 'expand'}
                  icon={
                    <IconTile tone="blue">
                      <Info color={iconTileColor('blue')} size={V3_ICON_SIZE} strokeWidth={2} />
                    </IconTile>
                  }
                  label="앱 정보"
                  onPress={() => setAppInfo((v) => !v)}
                />
                {appInfo && <AppInfoLegalRows state={legalLinkState} onOpen={openLegalLinkRow} />}
              </V3Card>
            </>
          )}
        </View>
      </ScrollView>
    </ScreenBackground>
  );
}
