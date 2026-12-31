import { useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SettingRow, SettingsList } from '../lib/account-ui/AccountRows';
import { Avatar, BrandStamp, EmptyState, ErrorState, ScreenBackground, SkeletonCard } from '../lib/design';
import { dockClearance } from '../lib/navigation/floating-dock-layout';
import { getRootScreenContentTopPadding } from '../lib/navigation/root-screen-layout';
import { AppInfoLegalRows, MyTripsSection } from '../lib/trip-ui/MyPageParts';
import { styles } from '../lib/trip-ui/MyPageStyles';
import { useMyPageController } from '../lib/trip-ui/useMyPageController';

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
          <BrandStamp size="md" />
          <Text accessibilityRole="header" style={styles.title}>
            마이페이지
          </Text>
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
              <Pressable
                accessibilityRole="button"
                onPress={() => router.push('/account')}
                style={({ pressed }) => [styles.profile, pressed && styles.pressed]}
              >
                <Avatar name={state.me.user.displayName} size={44} />
                <View style={styles.grow}>
                  <Text style={styles.name}>{state.me.user.displayName.trim() || '이름 없음'}</Text>
                  {!!state.me.user.email && <Text style={styles.meta}>{state.me.user.email}</Text>}
                </View>
                <Text style={styles.link}>계정 관리</Text>
              </Pressable>
              <MyTripsSection state={tripState} onRetry={loadTrips} />
              <View style={styles.section}>
                <Text accessibilityRole="header" style={styles.title}>
                  설정
                </Text>
                <SettingsList>
                  <SettingRow first label="알림" onPress={() => router.push('/notifications')} />
                  <SettingRow
                    label="앱 정보"
                    affordance={appInfo ? '접기' : '펼치기'}
                    onPress={() => setAppInfo((v) => !v)}
                  />
                  {appInfo && <AppInfoLegalRows state={legalLinkState} onOpen={openLegalLinkRow} />}
                </SettingsList>
              </View>
            </>
          )}
        </View>
      </ScrollView>
    </ScreenBackground>
  );
}
