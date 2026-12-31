import { useEffect, useRef, useState } from 'react';
import { router } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';
import { ChevronRight, Users, Wallet } from 'lucide-react-native';
import type { GetTripDetailResponse, SupportedCurrency, WalletBalance } from '@i-um/api-contract';

import { theme } from '../design';
import { localDateString } from '../trips/status';
import { getTripDetail, listTripParticipants } from '../trips/trip-api';
import { findTripCalendarDay } from '../trips/trip-tabs';
import { getTripWallet } from '../trips/wallet-api';
import { balanceLabels, transactionActions, walletActionLabels, type WalletAction } from '../trips/wallet-ledger';
import { buildWalletSourceOptions, WALLET_CURRENCY_OPTIONS } from '../trips/wallet-keypad';
import { BottomSheet } from './BottomSheet';
import { IconTile, iconTileColor, V3Button, V3Title, V3_ICON_SIZE } from './SecondaryScreenRows';
import { V3SheetRow, v3Text } from './V3Flat';
import { WalletChoices } from './WalletChoices';
import { WalletTransactionForm } from './WalletTransactionForm';

type WalletState =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; balances: WalletBalance[]; userId: string; detail: GetTripDetailResponse };

export function TripWalletSheet({ tripId, onClose }: { tripId: string; onClose: () => void }) {
  const [state, setState] = useState<WalletState>({ status: 'loading' });
  const detail = state.status === 'ready' ? state.detail : null;
  const day = detail && findTripCalendarDay(detail.days, localDateString());
  const [selection, setSelection] = useState<SupportedCurrency>();
  const currency = selection ?? detail?.trip.defaultCurrency ?? 'KRW';
  const [page, setPage] = useState<'balance' | 'manage' | WalletAction>('balance');
  const [attempt, setAttempt] = useState(0);
  const [notice, setNotice] = useState('');
  const busy = useRef(false);
  useEffect(() => {
    let active = true;
    void Promise.all([getTripWallet(tripId), listTripParticipants(tripId), getTripDetail(tripId)])
      .then(([wallet, members, detail]) => {
        if (!active) return;
        const self = members.participants.find((p) => p.participantId === members.currentUserParticipantId);
        if (!self) {
          setState({ status: 'error' });
          return;
        }
        setState({ status: 'ready', balances: wallet.balances, userId: self.userId, detail });
      })
      .catch(() => {
        if (active) setState({ status: 'error' });
      });
    return () => {
      active = false;
    };
  }, [tripId, attempt]);
  function refresh(message = '') {
    setState({ status: 'loading' });
    setPage('balance');
    setNotice(message);
    setAttempt((value) => value + 1);
  }
  const actions = transactionActions(
    state.status === 'ready',
    state.status === 'ready' && state.userId === detail?.trip.createdBy,
    !!detail?.trip.ledgerClosed,
  );
  function record(kind: 'regular' | 'public_fund') {
    if (!day || !actions.length) return;
    onClose();
    router.push({
      pathname: '/trips/[tripId]/days/[date]/expenses/quick',
      params: { tripId, date: day.id, walletKind: kind, walletCurrency: currency },
    });
  }
  const blockedHelp = detail?.trip.ledgerClosed
    ? '마감된 장부는 수정할 수 없어요.'
    : !day
      ? '오늘은 이 여행의 일정에 포함되지 않아요.'
      : null;
  function close() {
    if (!busy.current) onClose();
  }
  return (
    <BottomSheet flat scrollable showCloseButton={false} visible onClose={close}>
      <View style={styles.body}>
        {state.status === 'loading' ? (
          <Text accessibilityLiveRegion="polite" style={v3Text.caption}>
            잔액을 불러오는 중이에요.
          </Text>
        ) : state.status === 'error' ? (
          <>
            <V3Title>지갑을 불러오지 못했어요</V3Title>
            <Text style={v3Text.caption}>연결 상태와 여행 참여 권한을 확인해주세요.</Text>
            <V3Button label="다시 시도" onPress={() => refresh()} />
          </>
        ) : (
          <>
            {page === 'balance' ? (
              <>
                <V3Title>어떤 돈으로 썼나요?</V3Title>
                <WalletChoices
                  label="잔액 통화"
                  options={WALLET_CURRENCY_OPTIONS}
                  selected={currency}
                  onChange={setSelection}
                />
                {notice ? (
                  <Text accessibilityLiveRegion="polite" style={v3Text.caption}>
                    {notice}
                  </Text>
                ) : null}
                {blockedHelp ? <Text style={v3Text.caption}>{blockedHelp}</Text> : null}
                {buildWalletSourceOptions().map((option) => {
                  const fund = option.kind === 'public_fund';
                  const Icon = fund ? Users : Wallet;
                  const [personalBalance, fundBalance] = balanceLabels(state.balances, currency);
                  return (
                    <V3SheetRow
                      key={option.kind}
                      label={fund ? '공금' : '내 현금'}
                      caption={`잔액 ${fund ? fundBalance : personalBalance}`}
                      accessibilityHint="이 지갑으로 지출을 기록해요."
                      icon={
                        <IconTile tone={option.tone}>
                          <Icon color={iconTileColor(option.tone)} size={V3_ICON_SIZE} />
                        </IconTile>
                      }
                      disabled={!day || !actions.length}
                      onPress={() => record(option.kind)}
                      trailing={
                        day && actions.length ? <ChevronRight color={theme.color.v3.chevron} size={17} /> : undefined
                      }
                    />
                  );
                })}
                {actions.length ? (
                  <V3Button label="입금·이체 관리" onPress={() => setPage('manage')} tone="pale" />
                ) : null}
              </>
            ) : page === 'manage' ? (
              <>
                <V3Title>지갑 관리</V3Title>
                <Text style={v3Text.caption}>{currency}</Text>
                {actions.map((action) => (
                  <V3SheetRow label={walletActionLabels[action]} key={action} onPress={() => setPage(action)} />
                ))}
                <V3Button label="잔액 보기" tone="plain" onPress={() => setPage('balance')} />
              </>
            ) : actions.includes(page) ? (
              <WalletTransactionForm
                action={page}
                currency={currency}
                tripId={tripId}
                onBusy={(value) => {
                  busy.current = value;
                }}
                onCancel={() => refresh()}
                onDone={() => refresh('지갑에 반영했어요.')}
              />
            ) : (
              <Text style={v3Text.caption}>{blockedHelp}</Text>
            )}
          </>
        )}
        {(page === 'balance' || page === 'manage') && <V3Button label="닫기" onPress={close} tone="plain" />}
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({ body: { alignSelf: 'stretch', paddingTop: 6, gap: 10 } });
