import { useEffect, useRef, useState } from 'react';
import { router } from 'expo-router';
import { Card, PrimaryButton, SecondaryButton, TextInputField } from '../design';
import { TripScreen, TripStateCard, TripScreenHeader } from './TripScreenScaffold';
import { getTripDayItinerary } from '../trips/itinerary-api';
import { listTripParticipants } from '../trips/trip-api';
import { resolveTodayQuickExpenseInitialItemId } from '../trips/quick-expense';
import { createTripExpense } from '../trips/expense-api';
import { buildWalletCapture, type WalletKind } from '../trips/wallet-capture';
import { useTripShellState } from '../trips/trip-shell-context';
import { localDateString } from '../trips/status';
import { tripExpensesPath } from '../trips/routes';
import { apiErrorStatus } from '../auth/errors';

type Context = { itemId: string | null; place: string; members: string[]; payer: string | null };
export function TripWalletCapture({ tripId, dayId, kind }: { tripId: string; dayId: string; kind: WalletKind }) {
  const shell = useTripShellState();
  const detail = shell?.status === 'success' && shell.tripId === tripId ? shell.detail : null;
  const day = detail?.days.find((d) => d.id === dayId && d.date === localDateString());
  const [context, setContext] = useState<Context | null>(null),
    [failed, setFailed] = useState(false),
    [attempt, retry] = useState(0);
  const [amount, setAmount] = useState(''),
    [error, setError] = useState(''),
    [saving, setSaving] = useState(false),
    [uncertain, setUncertain] = useState(false);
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
        setContext({
          itemId,
          place: itinerary.scheduleItems.find((i) => i.id === itemId)?.place.name ?? '장소 미지정',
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
    if (!context || !detail || !day || running.current || uncertain) return;
    if (day.date !== localDateString() || detail.trip.ledgerClosed) {
      setError('기록 가능한 날짜 또는 장부 상태가 바뀌었어요. 지갑을 다시 열어주세요.');
      return;
    }
    const result = buildWalletCapture({
      kind,
      amount,
      currency: detail.trip.defaultCurrency,
      date: day.date,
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
      await createTripExpense(tripId, result.request);
      if (mounted.current) back();
    } catch (e) {
      if (mounted.current) {
        const status = apiErrorStatus(e);
        if (!status || status >= 500) {
          setUncertain(true);
          setError('저장 여부를 확인할 수 없어요. 중복으로 기록하지 않도록 장부를 먼저 확인해주세요.');
        } else setError('기록하지 못했어요. 여행 장부 상태와 입력 금액을 확인해주세요.');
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
  return (
    <TripScreen keyboardAware>
      <TripScreenHeader
        title={kind === 'public_fund' ? '공금으로 지출' : '내 돈으로 지출'}
        helper={'기록될 일정 · ' + context.place}
      />
      <Card>
        <TextInputField
          autoFocus
          label={'금액 · ' + detail.trip.defaultCurrency}
          accessibilityLabel="지출 금액"
          keyboardType={['KRW', 'JPY'].includes(detail.trip.defaultCurrency) ? 'number-pad' : 'decimal-pad'}
          value={amount}
          onChangeText={(s) => {
            setAmount(s);
            setError('');
          }}
          disabled={saving || uncertain}
          errorText={error || undefined}
          placeholder="0"
          helperText="동행과 공유하는 여행 장부에 저장해요. 개인 정산에는 아직 포함되지 않아요."
        />
        <PrimaryButton
          label={uncertain ? '장부에서 확인' : '금액 기록'}
          loading={saving}
          loadingLabel="기록 중…"
          onPress={uncertain ? () => router.replace(tripExpensesPath(tripId)) : () => void submit()}
        />
        <SecondaryButton label="취소" disabled={saving} onPress={back} />
      </Card>
    </TripScreen>
  );
}
