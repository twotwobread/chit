import { router } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';
import { ChevronRight, Users, Wallet } from 'lucide-react-native';

import { theme } from '../design';
import { localDateString } from '../trips/status';
import { findTripCalendarDay } from '../trips/trip-tabs';
import { useTripShellState } from '../trips/trip-shell-context';
import { buildWalletSourceOptions } from '../trips/wallet-keypad';
import { BottomSheet } from './BottomSheet';
import { IconTile, iconTileColor, V3Button, V3Title, V3_ICON_SIZE } from './SecondaryScreenRows';
import { V3SheetRow, v3Text } from './V3Flat';

/** Wallet source picker (mock 04): plain title, two 78dp rows without dividers or card border, plain close. */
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
  const blockedHelp = !detail
    ? '여행 정보를 확인할 수 없어요.'
    : detail.trip.ledgerClosed
      ? '마감된 장부는 수정할 수 없어요.'
      : !day
        ? '오늘은 이 여행의 일정에 포함되지 않아요.'
        : null;
  return (
    <BottomSheet flat showCloseButton={false} visible onClose={onClose}>
      <View style={styles.body}>
        <V3Title>어떤 돈으로 썼나요?</V3Title>
        {blockedHelp ? <Text style={[v3Text.caption, styles.help]}>{blockedHelp}</Text> : null}
        {ready
          ? buildWalletSourceOptions().map((option) => {
              const Icon = option.kind === 'public_fund' ? Users : Wallet;
              return (
                <V3SheetRow
                  accessibilityLabel={`${option.title}으로 지출 기록. ${option.helper}`}
                  caption={option.helper}
                  icon={
                    <IconTile tone={option.tone}>
                      <Icon color={iconTileColor(option.tone)} size={V3_ICON_SIZE} strokeWidth={2} />
                    </IconTile>
                  }
                  key={option.kind}
                  label={option.title}
                  onPress={() => record(option.kind)}
                  trailing={<ChevronRight color={theme.color.v3.chevron} size={17} strokeWidth={2} />}
                />
              );
            })
          : null}
        <V3Button label="닫기" onPress={onClose} style={styles.close} tone="plain" />
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  body: { alignSelf: 'stretch', paddingTop: 6 },
  close: { marginTop: 10 },
  help: { marginBottom: 8 },
});
