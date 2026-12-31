import { submitWalletWrite } from '../trips/wallet-persistence';
import { useEffect, useRef, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { ChevronDown, Delete } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { CreateTripExpenseRequest, SupportedCurrency, TripPlaceSummary, TripPlaceType } from '@i-um/api-contract';

import { ScreenBackground, theme } from '../design';
import { itineraryWalletColors } from '../design/itinerary-wallet-colors';
import { TripScreen, TripStateCard } from './TripScreenScaffold';
import { PlaceTypeIconTile } from './PlaceTypeIcon';
import {
  V3Button,
  V3Footer,
  V3ListRow,
  V3Label,
  V3Title,
  V3_SCREEN_PADDING,
  V3_SECTION_GAP,
} from './SecondaryScreenRows';
import { v3Text } from './V3Flat';
import {
  WALLET_CURRENCY_OPTIONS,
  applyWalletKeypadKey,
  formatWalletAmountDigits,
  formatWalletAmountPreview,
  keypadRows,
  resolveWalletCurrencyChange,
  walletCurrencyLabel,
  walletKeypadKeys,
} from '../trips/wallet-keypad';
import { getTripDayItinerary } from '../trips/itinerary-api';
import { listTripParticipants } from '../trips/trip-api';
import { formatAmountInput, resolveTodayQuickExpenseInitialItemId } from '../trips/quick-expense';
import { cancelExpenseReceiptDraft } from '../trips/expense-api';
import { buildWalletCapture, type WalletKind } from '../trips/wallet-capture';
import { useTripShellState } from '../trips/trip-shell-context';
import { localDateString } from '../trips/status';
import { tripExpensesPath } from '../trips/routes';
import { WalletSubmission, walletRequestId } from '../trips/wallet-ledger';
import { walletWriteUncertain } from '../trips/wallet-api';
import { ReceiptCaptureScanner } from './ReceiptCaptureScanner';
import { WalletReceiptReview, type ReviewedReceipt } from './WalletReceiptReview';
import { WalletChoices } from './WalletChoices';

const methods = { 현금: 'cash', 카드: 'card', 간편결제: 'pay' } as const;
const methodLabels = ['현금', '카드', '간편결제'] as const;

const v3 = theme.color.v3;

type Context = {
  itemId: string | null;
  place: string;
  placeType: TripPlaceType;
  places: TripPlaceSummary[];
  userId: string;
  members: string[];
  payer: string | null;
};

/** Wallet amount capture (mock 05): label + Jua title, digits with a unit select, place row, keypad, footer. */
export function TripWalletCapture({ tripId, dayId, kind }: { tripId: string; dayId: string; kind: WalletKind }) {
  const shell = useTripShellState();
  const insets = useSafeAreaInsets();
  const detail = shell?.status === 'success' && shell.tripId === tripId ? shell.detail : null;
  const day = detail?.days.find((d) => d.id === dayId && d.date === localDateString());
  const [context, setContext] = useState<Context | null>(null),
    [failed, setFailed] = useState(false),
    [attempt, retry] = useState(0);
  const [amount, setAmount] = useState(''),
    [error, setError] = useState(''),
    [saving, setSaving] = useState(false),
    [uncertain, setUncertain] = useState(false);
  // Starts at the trip default; a change applies only to this expense and never converts the typed number.
  const [currency, setCurrency] = useState<SupportedCurrency>(detail?.trip.defaultCurrency ?? 'KRW'),
    [currencyOpen, setCurrencyOpen] = useState(false);
  const currencyTouched = useRef(false);
  const { walletCurrency } = useLocalSearchParams<{ walletCurrency?: string }>();
  const defaultCurrency =
    WALLET_CURRENCY_OPTIONS.find((option) => option === walletCurrency) ?? detail?.trip.defaultCurrency;
  useEffect(() => {
    if (defaultCurrency && !currencyTouched.current) setCurrency(defaultCurrency);
  }, [defaultCurrency]);
  const [method, setMethod] = useState<keyof typeof methods>('현금');
  const submission = useRef(new WalletSubmission<CreateTripExpenseRequest>()).current;
  const scanGeneration = useRef(0);
  const [scannerSession, setScannerSession] = useState<number | null>(null);
  function closeScanner() {
    scanGeneration.current++;
    setScannerSession(null);
  }
  const [receipt, setReceipt] = useState<ReviewedReceipt | null>(null);
  const [review, setReview] = useState<ReviewedReceipt | null>(null);
  const running = useRef(false),
    mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    if (!day) return;
    let active = true;
    setContext(null);
    setFailed(false);
    void Promise.all([getTripDayItinerary(tripId, day.id), listTripParticipants(tripId)])
      .then(([itinerary, members]) => {
        if (!active) return;
        const itemId = resolveTodayQuickExpenseInitialItemId(itinerary.scheduleItems);
        const item = itinerary.scheduleItems.find((i) => i.id === itemId);
        const self = members.participants.find((p) => p.participantId === members.currentUserParticipantId);
        if (!self) throw new Error('Missing participant');
        setContext({
          userId: self.userId,
          itemId,
          place: item?.place.name ?? '장소 미지정',
          placeType: item?.place.placeType ?? 'etc',
          places: [...new Map(itinerary.scheduleItems.map(({ place }) => [place.id, place])).values()],
          members: members.participants.map((p) => p.participantId),
          payer: members.currentUserParticipantId,
        });
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [day, tripId, attempt]);
  function back() {
    if (router.canGoBack()) router.back();
    else router.replace(tripExpensesPath(tripId));
  }
  async function submit() {
    if (!context || !detail || !day || running.current || (uncertain && !submission.pending?.requestId)) return;
    if (!submission.pending && (day.date !== localDateString() || detail.trip.ledgerClosed)) {
      setError('기록 가능한 날짜 또는 장부 상태가 바뀌었어요. 지갑을 다시 열어주세요.');
      return;
    }
    const result = submission.pending
      ? { ok: true as const, request: submission.pending }
      : buildWalletCapture({
          kind,
          paymentMethod: methods[method],
          requestId: walletRequestId(),
          amount,
          currency,
          receipt,
          date: receipt?.date ?? day.date,
          dayId: day.id,
          itemId: context.itemId,
          payer: context.payer,
          participants: context.members,
        });
    if (!result.ok) {
      setError(result.message);
      return;
    }
    running.current = true;
    setSaving(true);
    setError('');
    try {
      await submission.send(
        result.request,
        (body) => submitWalletWrite(context.userId, tripId, { type: 'expense', body }),
        walletWriteUncertain,
      );
      if (mounted.current) back();
    } catch (e) {
      if (mounted.current) {
        if (walletWriteUncertain(e)) {
          setUncertain(true);
          setError('저장 여부를 확인할 수 없어요. 같은 요청으로 다시 시도해주세요.');
        } else {
          setUncertain(false);
          setError('기록하지 못했어요. 여행 장부 상태와 입력 금액을 확인해주세요.');
        }
      }
    } finally {
      running.current = false;
      if (mounted.current) setSaving(false);
    }
  }
  if (!detail || !day || !context || failed)
    return (
      <TripScreen>
        <TripStateCard
          loading={shell?.status === 'loading' || Boolean(day && !context && !failed)}
          title={
            failed ? '지갑 정보를 불러오지 못했어요.' : day ? '지갑을 여는 중…' : '오늘 이 여행에 기록할 수 없어요.'
          }
          primaryAction={
            failed ? { label: '다시 시도', onPress: () => retry((x) => x + 1) } : { label: '돌아가기', onPress: back }
          }
        />
      </TripScreen>
    );
  const preview = formatWalletAmountPreview(amount, currency);
  const press = (key: string) => {
    if (saving || uncertain) return;
    setAmount((current) => applyWalletKeypadKey(current, key, currency));
    setError('');
  };
  return (
    <ScreenBackground style={styles.root}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.heading}>
          <V3Label>{kind === 'public_fund' ? '공금으로 지출' : '내 돈으로 지출'}</V3Label>
          <V3Title>얼마를 썼나요?</V3Title>
        </View>
        <View style={styles.money}>
          <Text
            accessibilityLabel={`지출 금액 ${preview}`}
            accessibilityLiveRegion="polite"
            adjustsFontSizeToFit
            minimumFontScale={0.5}
            numberOfLines={1}
            style={styles.amount}
          >
            {formatWalletAmountDigits(amount)}
          </Text>
          <Pressable
            accessibilityHint="이번 지출의 통화만 바꿔요. 금액은 환산하지 않아요."
            accessibilityLabel={`지출 통화 ${currency}`}
            accessibilityRole="button"
            accessibilityState={{ expanded: currencyOpen, disabled: saving || uncertain }}
            disabled={saving || uncertain}
            onPress={() => setCurrencyOpen((open) => !open)}
            style={({ pressed }) => [styles.currencyButton, pressed ? styles.pressed : null]}
          >
            <Text style={styles.currencyText}>{walletCurrencyLabel(currency)}</Text>
            <ChevronDown color={itineraryWalletColors.currencySelect} size={16} strokeWidth={2.4} />
          </Pressable>
        </View>
        {currencyOpen ? (
          <View accessibilityRole="radiogroup" style={styles.currencyList}>
            {WALLET_CURRENCY_OPTIONS.map((option) => {
              const selected = option === currency;
              return (
                <Pressable
                  accessibilityLabel={`${option}${option === detail.trip.defaultCurrency ? ' 여행 기본 통화' : ''}`}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: selected }}
                  key={option}
                  onPress={() => {
                    const change = resolveWalletCurrencyChange(amount, currency, option);
                    if (!change.ok) {
                      setError(change.message);
                      setCurrencyOpen(false);
                      return;
                    }
                    currencyTouched.current = true;
                    setAmount(change.amount);
                    setCurrency(option);
                    setCurrencyOpen(false);
                    setError('');
                  }}
                  style={({ pressed }) => [styles.currencyOption, pressed ? styles.keyPressed : null]}
                >
                  <Text style={[styles.currencyOptionText, selected ? styles.currencyOptionTextSelected : null]}>
                    {walletCurrencyLabel(option)}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        ) : null}
        <WalletChoices
          label="결제 수단"
          options={methodLabels}
          selected={method}
          onChange={setMethod}
          disabled={saving || uncertain}
        />
        <Text style={v3Text.caption}>
          {method === '현금'
            ? `${kind === 'public_fund' ? '공금' : '내 현금'} 잔액에서 차감해요.`
            : '지갑 잔액 차감 없이 지출만 기록해요.'}
        </Text>
        <V3ListRow
          label={receipt ? '첨부한 영수증 수정' : '영수증 촬영·첨부'}
          caption={receipt ? receipt.date : undefined}
          disclosure="navigate"
          disabled={saving || uncertain}
          onPress={() =>
            receipt ? setReview({ ...receipt, amount, currency }) : setScannerSession(++scanGeneration.current)
          }
        />
        <View style={styles.placeRow}>
          <PlaceTypeIconTile tone="mint" type={receipt ? 'etc' : context.placeType} />
          <View style={styles.placeBody}>
            <Text style={styles.placeName}>{receipt ? receipt.name || '장소 미지정' : context.place}</Text>
            <Text style={v3Text.caption}>{receipt ? '영수증 장소' : '기록할 일정'}</Text>
          </View>
        </View>
        <View style={styles.keys}>
          {keypadRows(walletKeypadKeys(currency)).map((row) => (
            <View key={row.join('-')} style={styles.keyRow}>
              {row.map((key) => (
                <Pressable
                  accessibilityLabel={key === 'backspace' ? '지우기' : key === '.' ? '소수점' : key}
                  accessibilityRole="keyboardkey"
                  disabled={saving || uncertain}
                  key={key}
                  onPress={() => press(key)}
                  style={({ pressed }) => [styles.key, pressed ? styles.keyPressed : null]}
                >
                  {key === 'backspace' ? (
                    <Delete color={v3.ink} size={22} strokeWidth={2} />
                  ) : (
                    <Text style={styles.keyText}>{key}</Text>
                  )}
                </Pressable>
              ))}
            </View>
          ))}
        </View>
        {error ? (
          <Text accessibilityLiveRegion="polite" style={styles.error}>
            {error}
          </Text>
        ) : null}
        <Text style={[v3Text.note, styles.note]}>이번 지출에만 적용 · 자동 환산 안 함</Text>
      </ScrollView>
      {scannerSession !== null && (
        <ReceiptCaptureScanner
          tripId={tripId}
          visible
          onClose={closeScanner}
          onDirectInput={closeScanner}
          onDraftCreated={(draft) => {
            if (!mounted.current || scannerSession !== scanGeneration.current) {
              void cancelExpenseReceiptDraft(tripId, draft.id).catch(() => undefined);
              return;
            }
            const candidate = draft.extraction;
            const unit = candidate.totalAmountMinor == null ? currency : (candidate.currency ?? currency);
            closeScanner();
            setReview({
              id: draft.id,
              currency: unit,
              date: candidate.expenseDate ?? day.date,
              amount: candidate.totalAmountMinor == null ? amount : formatAmountInput(candidate.totalAmountMinor, unit),
              name: candidate.placeCandidateName || candidate.merchantName || '',
              address: candidate.placeCandidateAddress || candidate.merchantAddress || '',
              tripPlaceId: null,
            });
          }}
        />
      )}
      {review && (
        <WalletReceiptReview
          initial={review}
          places={context.places}
          tripId={tripId}
          onClose={() => {
            if (!receipt) void cancelExpenseReceiptDraft(tripId, review.id).catch(() => undefined);
            setReview(null);
          }}
          onConfirm={(confirmed) => {
            currencyTouched.current = true;
            setReceipt(confirmed);
            setAmount(confirmed.amount);
            setCurrency(confirmed.currency);
            setReview(null);
            setError('');
          }}
        />
      )}
      <V3Footer bottomInset={insets.bottom}>
        <V3Button
          accessibilityHint="함께 정산할 금액에는 포함되지 않아요."
          label={uncertain ? '같은 요청 다시 시도' : `${preview} 기록하기`}
          loading={saving}
          loadingLabel="기록 중…"
          onPress={() => void submit()}
        />
      </V3Footer>
    </ScreenBackground>
  );
}

const styles = StyleSheet.create({
  amount: {
    color: v3.ink,
    flex: 1,
    fontFamily: theme.font.family.bold,
    fontSize: 35,
    fontVariant: ['tabular-nums'],
    fontWeight: theme.font.weight.bold,
    letterSpacing: -1,
  },
  content: { padding: V3_SCREEN_PADDING, paddingBottom: theme.space[8] },
  currencyButton: {
    alignItems: 'center',
    backgroundColor: v3.section,
    borderRadius: 13,
    flexDirection: 'row',
    flexShrink: 0,
    gap: 4,
    justifyContent: 'center',
    minHeight: 46,
    paddingHorizontal: 10,
  },
  currencyList: {
    backgroundColor: v3.section,
    borderRadius: 13,
    marginBottom: 6,
    paddingVertical: 4,
  },
  currencyOption: { justifyContent: 'center', minHeight: theme.layout.tapMin, paddingHorizontal: 14 },
  currencyOptionText: {
    color: itineraryWalletColors.currencySelect,
    fontFamily: theme.font.family.regular,
    fontSize: 16,
  },
  currencyOptionTextSelected: {
    color: v3.accent,
    fontFamily: theme.font.family.bold,
    fontWeight: theme.font.weight.bold,
  },
  currencyText: {
    color: itineraryWalletColors.currencySelect,
    fontFamily: theme.font.family.bold,
    fontSize: 16,
    fontWeight: theme.font.weight.bold,
  },
  error: {
    color: v3.accent,
    fontFamily: theme.font.family.regular,
    fontSize: 13,
    lineHeight: 18,
    marginTop: 8,
    textAlign: 'center',
  },
  heading: { gap: V3_SECTION_GAP, marginBottom: V3_SECTION_GAP },
  key: { alignItems: 'center', borderRadius: 12, flex: 1, height: 52, justifyContent: 'center' },
  keyPressed: { backgroundColor: itineraryWalletColors.keyPressed },
  keyRow: { flexDirection: 'row', gap: 5 },
  keyText: { color: v3.ink, fontFamily: theme.font.family.regular, fontSize: 23 },
  keys: {
    backgroundColor: v3.section,
    borderRadius: 24,
    gap: 5,
    marginTop: 4,
    padding: 10,
  },
  money: {
    alignItems: 'center',
    borderBottomColor: itineraryWalletColors.amountUnderline,
    borderBottomWidth: 2,
    flexDirection: 'row',
    gap: 6,
    justifyContent: 'space-between',
    paddingBottom: 12,
  },
  note: { marginVertical: 6 },
  placeBody: { flex: 1, minWidth: 0 },
  placeName: {
    color: v3.ink,
    fontFamily: theme.font.family.bold,
    fontSize: 16,
    fontWeight: theme.font.weight.bold,
    lineHeight: 23,
  },
  placeRow: { alignItems: 'center', flexDirection: 'row', gap: 12, minHeight: 50 },
  pressed: { opacity: 0.72 },
  root: { flex: 1 },
});
