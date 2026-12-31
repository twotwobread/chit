import { router } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';
import { PrimaryButton, SecondaryButton, theme } from '../design';
import { localDateString } from '../trips/status';
import { findTripCalendarDay } from '../trips/trip-tabs';
import { useTripShellState } from '../trips/trip-shell-context';
import { BottomSheet } from './BottomSheet';

export function TripWalletSheet({ tripId, onClose }: { tripId: string; onClose: () => void }) {
  const shell = useTripShellState();
  const detail = shell?.status === 'success' && shell.tripId === tripId ? shell.detail : null;
  const day = detail && findTripCalendarDay(detail.days, localDateString());
  const ready = day && !detail?.trip.ledgerClosed;
  function record(kind: 'regular' | 'public_fund') {
    if (!ready) return;
    onClose();
    router.push({
      pathname: '/trips/[tripId]/days/[date]/expenses/quick',
      params: { tripId, date: day.id, walletKind: kind },
    });
  }
  return (
    <BottomSheet visible onClose={onClose}>
      <View style={styles.body}>
        <Text accessibilityRole="header" style={styles.title}>
          여행 지갑
        </Text>
        <Text style={styles.help}>
          {!detail
            ? '여행 정보를 확인할 수 없어요.'
            : detail.trip.ledgerClosed
              ? '마감된 장부는 수정할 수 없어요.'
              : !day
                ? '오늘은 이 여행의 일정에 포함되지 않아요.'
                : '어느 돈으로 결제했나요?'}
        </Text>
        {ready ? (
          <>
            <PrimaryButton label="내 돈으로 지출 기록" onPress={() => record('regular')} />
            <SecondaryButton label="공금으로 지출 기록" onPress={() => record('public_fund')} />
          </>
        ) : null}
        <SecondaryButton label="닫기" onPress={onClose} />
      </View>
    </BottomSheet>
  );
}
const styles = StyleSheet.create({
  body: { gap: theme.space[3] },
  title: { fontSize: theme.font.size.titleLg, fontWeight: '700', color: theme.color.textStrong },
  help: { color: theme.color.textMuted, fontSize: theme.font.size.label },
});
