import { CurrencyField } from '../../../lib/trip-ui/ExpenseCurrencyPickerSheet';
import { isZeroDecimalCurrency } from '../../../lib/trips/currencies';
import { parseAmountMinor } from '../../../lib/trips/quick-expense';
import { useCallback, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type {
  SupportedCurrency,
  GetEventResponse,
  GetEventSettlementResponse,
  ListEventExpensesResponse,
} from '@i-um/api-contract';

import { Plus, ReceiptText, Users } from 'lucide-react-native';

import { ErrorState, LoadingState, ScreenBackground, theme } from '../../../lib/design';
import { createEventExpense, getEvent, getEventSettlement, listEventExpenses } from '../../../lib/trips/meeting-api';
import {
  buildCreateEventExpenseRequest,
  buildEventLedgerViewModel,
  buildEventSettlementSummaryLabels,
  eventParticipantIds,
  firstEventParticipantId,
} from '../../../lib/trips/event-ledger';

import { LedgerClosePanel } from '../../../lib/trip-ui/LedgerClosePanel';
import {
  IconTile,
  iconTileColor,
  V3_ICON_SIZE,
  V3Button,
  v3ButtonColor,
  V3Card,
  V3CenterText,
  V3Hero,
  V3Label,
  V3ListRow,
  V3Num,
  V3SectionHeader,
  V3Title,
  v3ScrollContentStyle,
} from '../../../lib/trip-ui/SecondaryScreenRows';

export default function EventExpensesScreen() {
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ eventId?: string }>();
  const eventId = typeof params.eventId === 'string' ? params.eventId : '';
  const [eventResponse, setEventResponse] = useState<GetEventResponse | null>(null);
  const [expensesResponse, setExpensesResponse] = useState<ListEventExpensesResponse | null>(null);
  const [settlementResponse, setSettlementResponse] = useState<GetEventSettlementResponse | null>(null);
  const [titleInput, setTitleInput] = useState('');
  const [amountInput, setAmountInput] = useState('');
  const [selectedCurrency, setSelectedCurrency] = useState<SupportedCurrency>();
  const currency = selectedCurrency ?? eventResponse?.event.defaultCurrency ?? 'KRW';
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [closed, setClosed] = useState(false);
  const [composerOpen, setComposerOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!eventId) {
      setError('약속 정보를 찾을 수 없어요.');
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [eventResult, expensesResult, settlementResult] = await Promise.all([
        getEvent(eventId),
        listEventExpenses(eventId),
        getEventSettlement(eventId),
      ]);
      setEventResponse(eventResult);
      setExpensesResponse(expensesResult);
      setSettlementResponse(settlementResult);
    } catch {
      setError('약속 장부를 불러오지 못했어요.');
    } finally {
      setLoading(false);
    }
  }, [eventId]);

  useEffect(() => {
    void load();
  }, [load]);

  const onSave = useCallback(async () => {
    if (!eventResponse || !eventId) {
      return;
    }
    const payerParticipantId = firstEventParticipantId(eventResponse.participants);
    const participantIds = eventParticipantIds(eventResponse.participants);
    if (!payerParticipantId || participantIds.length === 0) {
      setError('참여자 정보를 확인할 수 없어요.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await createEventExpense(
        eventId,
        buildCreateEventExpenseRequest({
          title: titleInput,
          expenseDate: eventResponse.event.startDate,
          amountText: amountInput,
          currency,
          payerParticipantId,
          participantIds,
        }),
      );
      setTitleInput('');
      setAmountInput('');
      setComposerOpen(false);
      await load();
    } catch {
      setError('지출을 저장하지 못했어요. 제목과 금액을 확인해주세요.');
    } finally {
      setSaving(false);
    }
  }, [amountInput, currency, eventId, eventResponse, load, titleInput]);

  if (loading) {
    return (
      <ScreenBackground style={[styles.stateContent, { paddingTop: insets.top + theme.space[6] }]}>
        <LoadingState body="약속 지출과 정산을 확인하고 있어요." title="약속 장부를 불러오는 중" />
      </ScreenBackground>
    );
  }

  if (error && (!eventResponse || !expensesResponse || !settlementResponse)) {
    return (
      <ScreenBackground style={[styles.stateContent, { paddingTop: insets.top + theme.space[6] }]}>
        <ErrorState
          action={{ label: '약속으로 돌아가기', onPress: () => router.back() }}
          body={error}
          title="약속 장부 오류"
        />
      </ScreenBackground>
    );
  }

  if (!eventResponse || !expensesResponse || !settlementResponse) {
    return null;
  }

  const viewModel = buildEventLedgerViewModel(expensesResponse);
  const settlementLabels = buildEventSettlementSummaryLabels(settlementResponse);
  const canSave =
    titleInput.trim().length > 0 && parseAmountMinor(amountInput, currency).ok && eventResponse.participants.length > 0;

  const hasExpenses = viewModel.rows.length > 0;
  const settlementIcon = (
    <IconTile tone="mint">
      <Users color={iconTileColor('mint')} size={V3_ICON_SIZE} strokeWidth={2} />
    </IconTile>
  );

  return (
    <ScreenBackground style={{ paddingTop: insets.top }}>
      <ScrollView contentContainerStyle={[v3ScrollContentStyle, { paddingBottom: insets.bottom + 24 }]}>
        <V3Label>{eventResponse.event.title}</V3Label>
        <V3Title>
          함께 쓴 돈{'  '}
          <V3Num>{viewModel.totalLabel}</V3Num>
        </V3Title>

        {error ? <Text style={styles.errorText}>{error}</Text> : null}

        <LedgerClosePanel eventId={eventId} onClosed={setClosed} />

        <V3Card>
          {hasExpenses ? (
            viewModel.rows.map((row) => (
              <V3ListRow
                caption={row.payerLabel}
                emphasis
                key={row.id}
                label={row.title}
                trailing={<V3Num style={styles.rowAmount}>{row.amountLabel}</V3Num>}
              />
            ))
          ) : (
            <>
              <V3Hero tone="gold">
                <ReceiptText color={iconTileColor('gold')} size={44} strokeWidth={1.8} />
              </V3Hero>
              <V3CenterText>아직 기록한 지출이 없어요.</V3CenterText>
            </>
          )}
          {!closed && !composerOpen ? (
            <V3Button
              icon={<Plus color={v3ButtonColor('primary')} size={19} strokeWidth={2.4} />}
              label={hasExpenses ? '지출 추가하기' : '첫 지출 기록하기'}
              onPress={() => {
                setError(null);
                setSelectedCurrency(undefined);
                setComposerOpen(true);
              }}
            />
          ) : null}
        </V3Card>

        {!closed && composerOpen ? (
          <V3Card style={styles.formCard}>
            <TextInput
              accessibilityLabel="지출 제목"
              autoFocus
              onChangeText={setTitleInput}
              placeholder="예: 저녁 식사"
              placeholderTextColor={theme.color.v3.muted}
              style={styles.input}
              value={titleInput}
            />
            <CurrencyField
              label="지출 통화"
              currency={currency}
              disabled={saving}
              onSelectCurrency={setSelectedCurrency}
            />
            <TextInput
              accessibilityLabel={`지출 금액 ${currency}`}
              keyboardType={isZeroDecimalCurrency(currency) ? 'number-pad' : 'decimal-pad'}
              onChangeText={setAmountInput}
              placeholder={`금액 (${currency})`}
              placeholderTextColor={theme.color.v3.muted}
              style={[styles.input, styles.amountInput]}
              value={amountInput}
            />
            <V3Button disabled={!canSave} label="지출 저장" loading={saving} onPress={onSave} />
            <V3Button
              disabled={saving}
              label="취소"
              onPress={() => {
                setComposerOpen(false);
                setTitleInput('');
                setAmountInput('');
              }}
              style={styles.tightButton}
              tone="plain"
            />
          </V3Card>
        ) : null}

        <V3SectionHeader title="정산 미리보기" />
        <V3Card>
          {settlementLabels.length === 0 ? (
            <V3ListRow
              caption={hasExpenses ? '지금은 주고받을 금액이 없어요.' : '지출을 기록하면 여기에 보여요.'}
              icon={settlementIcon}
              label="정산할 금액이 없어요"
            />
          ) : (
            settlementLabels.map((label) => <V3ListRow emphasis icon={settlementIcon} key={label} label={label} />)
          )}
        </V3Card>
      </ScrollView>
    </ScreenBackground>
  );
}

const styles = StyleSheet.create({
  amountInput: {
    fontFamily: theme.font.family.bold,
    fontVariant: ['tabular-nums'],
    fontWeight: theme.font.weight.bold,
  },
  errorText: {
    color: theme.color.danger,
    fontFamily: theme.font.family.semibold,
    fontSize: 14,
  },
  formCard: {
    gap: 8,
    paddingVertical: 16,
  },
  input: {
    backgroundColor: theme.color.v3.button.plain.bg,
    borderRadius: 15,
    color: theme.color.v3.ink,
    fontFamily: theme.font.family.regular,
    fontSize: 16,
    height: 50,
    paddingHorizontal: 16,
  },
  rowAmount: {
    color: theme.color.v3.ink,
    fontSize: 14,
  },
  stateContent: {
    justifyContent: 'center',
    paddingHorizontal: theme.space[5],
  },
  tightButton: {
    marginTop: 0,
  },
});
