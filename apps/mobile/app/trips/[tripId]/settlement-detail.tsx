import { useCallback, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';

import { theme } from '../../../lib/design';
import { SettlementConclusions } from '../../../lib/trip-ui/SettlementConclusions';
import { V3Card } from '../../../lib/trip-ui/SecondaryScreenRows';
import { ExpenseRow } from '../../../lib/trip-ui/ExpenseRow';
import { TripScreen, TripScreenHeader, TripStateCard } from '../../../lib/trip-ui/TripScreenScaffold';
import { listTripExpenses } from '../../../lib/trips/expense-api';
import { getTripSettlement } from '../../../lib/trips/settlement-api';
import {
  buildSettlementDetailViewModel,
  buildSettlementExpenseHistoryDayInputs,
  settlementTransferFailureState,
  type SettlementDetailCurrencySectionViewModel,
  type SettlementDetailExpenseRowViewModel,
  type SettlementDetailViewModel,
  type SettlementTransferFailureViewModel,
} from '../../../lib/trips/settlement';
import { resolveTripShellDetail } from '../../../lib/trips/trip-shell-detail';
import { useTripShellState } from '../../../lib/trips/trip-shell-context';

type SettlementDetailState =
  | { status: 'loading' }
  | { status: 'ready'; viewModel: SettlementDetailViewModel }
  | { status: 'auth' }
  | { status: 'notFound' }
  | { status: 'error'; error: Extract<SettlementTransferFailureViewModel, { status: 'error' }> };

export default function SettlementDetailScreen() {
  const { tripId: tripIdParam } = useLocalSearchParams<{ tripId?: string | string[] }>();
  const tripId = Array.isArray(tripIdParam) ? tripIdParam[0] : tripIdParam;
  const shellState = useTripShellState();
  const [state, setState] = useState<SettlementDetailState>({ status: 'loading' });

  const load = useCallback(async () => {
    if (!tripId) {
      setState({ status: 'notFound' });
      return;
    }

    const shellDetail = resolveTripShellDetail(shellState, tripId);
    if (shellDetail.status === 'pending') {
      return;
    }
    if (shellDetail.status !== 'success') {
      setState(settlementDetailShellFailureState(shellDetail.status));
      return;
    }

    setState({ status: 'loading' });
    try {
      const [settlement, expenses] = await Promise.all([getTripSettlement(tripId), listTripExpenses(tripId)]);
      const expenseDays = buildSettlementExpenseHistoryDayInputs(shellDetail.detail.days, expenses);
      setState({
        status: 'ready',
        viewModel: buildSettlementDetailViewModel({ tripId, settlement, expenseDays }),
      });
    } catch (error) {
      setState(settlementDetailFailureState(error));
    }
  }, [shellState, tripId]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  return (
    <TripScreen>
      {state.status === 'loading' ? <TripStateCard loading title="정산 장부 상세를 불러오는 중..." /> : null}
      {state.status === 'auth' ? (
        <TripStateCard
          helper="정산 장부 상세는 일정 참여자만 볼 수 있어요. 로그인 후 다시 열어주세요."
          primaryAction={{ label: '로그인하기', onPress: () => router.replace('/login') }}
          title="로그인이 필요해요."
        />
      ) : null}
      {state.status === 'notFound' ? (
        <TripStateCard
          helper="로그인한 계정이 이 여행의 현재 참여자인지 확인해주세요."
          primaryAction={{ label: '홈으로', onPress: () => router.replace('/') }}
          title="정산 장부 상세를 볼 수 없어요."
        />
      ) : null}
      {state.status === 'error' ? (
        <TripStateCard
          helper={state.error.helper}
          primaryAction={{ label: state.error.actionLabel, onPress: () => void load() }}
          title={state.error.title}
        />
      ) : null}
      {state.status === 'ready' ? <SettlementDetailContent viewModel={state.viewModel} /> : null}
    </TripScreen>
  );
}

function SettlementDetailContent({ viewModel }: { viewModel: SettlementDetailViewModel }) {
  return (
    <>
      <TripScreenHeader title={viewModel.title} />
      <V3Card>
        <View style={styles.noticeContent}>
          <Text style={styles.noticeTitle}>{viewModel.latestNotice}</Text>
          <Text style={styles.noticeHelper}>장부 기록이 바뀌면 이 상세 내역도 최신 기준으로 다시 계산됩니다.</Text>
          <Text style={styles.formulaText}>{viewModel.formulaCopy}</Text>
        </View>
      </V3Card>
      {viewModel.currencySections.length === 0 ? (
        <Text style={styles.emptyText}>아직 기록한 지출이 없어요.</Text>
      ) : null}
      {viewModel.currencySections.map((section) => (
        <SettlementDetailCurrencySection key={section.currency} section={section} />
      ))}
    </>
  );
}

function SettlementDetailCurrencySection({ section }: { section: SettlementDetailCurrencySectionViewModel }) {
  return (
    <>
      <Text accessibilityRole="header" style={styles.sectionTitle}>
        {section.title}
      </Text>
      {section.transferRows.length === 0 ? <Text style={styles.sectionHelper}>보낼 금액이 없어요.</Text> : null}
      <SettlementConclusions
        currency={section.currency}
        people={section.balanceRows}
        transfers={section.transferRows}
        receipts={section.includedExpenses}
      />
      <Text style={styles.sectionHelper}>
        총 결제 {section.totalPaidAmountLabel} · 총 부담 {section.totalShareAmountLabel}
      </Text>
      <SettlementDetailExpenseSection rows={section.includedExpenses} title="정산 포함 장부 기록" />
      <SettlementDetailExpenseSection rows={section.excludedExpenses} title="정산 제외 장부 기록" />
    </>
  );
}

function SettlementDetailExpenseSection({
  rows,
  title,
}: {
  title: string;
  rows: SettlementDetailExpenseRowViewModel[];
}) {
  return (
    <V3Card>
      <View style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>{title}</Text>
        <Text style={styles.sectionHelper}>{rows.length}건</Text>
      </View>
      {rows.length === 0 ? (
        <Text style={styles.emptyText}>해당 장부 기록이 없어요.</Text>
      ) : (
        <View style={styles.expenseList}>
          {rows.map((row, index) => (
            <View key={row.id} style={[styles.expenseEvidenceCard, index === 0 ? null : styles.rowDivider]}>
              <ExpenseRow
                accessibilityLabel={`${row.title} ${row.amountLabel}. ${row.contextLabel} · ${row.categoryLabel} · ${row.payerLabel} · ${row.settlementLabel}`}
                amount={row.amountMinor}
                category={row.category}
                currency={row.currency}
                first
                payerLabel={row.payerLabel}
                settlementLabel={row.settlementLabel}
                splitLabel={row.contextLabel}
                title={row.title}
              />
              <View style={styles.splitList}>
                {row.splitRows.map((split, splitIndex) => (
                  <View key={`${row.id}-${split.displayName}-${splitIndex}`} style={styles.splitRow}>
                    <Text style={styles.splitName}>{split.displayName}</Text>
                    <Text style={styles.splitAmount}>{split.amountLabel}</Text>
                  </View>
                ))}
              </View>
            </View>
          ))}
        </View>
      )}
    </V3Card>
  );
}

function settlementDetailShellFailureState(status: 'auth' | 'notFound' | 'error'): SettlementDetailState {
  if (status === 'error') {
    return {
      status: 'error',
      error: {
        status: 'error',
        title: '정산 장부 상세를 불러오지 못했어요.',
        helper: '잠시 후 다시 시도해주세요.',
        actionLabel: '다시 시도',
      },
    };
  }
  return { status };
}

function settlementDetailFailureState(error: unknown): SettlementDetailState {
  const failure = settlementTransferFailureState(error);
  if (failure.status === 'auth') {
    return { status: 'auth' };
  }
  if (failure.status === 'notFound') {
    return { status: 'notFound' };
  }
  return { status: 'error', error: failure };
}

const styles = StyleSheet.create({
  emptyText: {
    color: theme.color.textMuted,
    fontFamily: theme.font.family.regular,
    fontSize: theme.font.size.body,
    paddingHorizontal: theme.space[5],
    paddingVertical: theme.space[5],
    textAlign: 'center',
  },
  expenseEvidenceCard: {
    backgroundColor: theme.color.surface,
    gap: theme.space[3],
    paddingBottom: theme.space[4],
  },
  expenseList: {
    paddingBottom: theme.space[3],
  },

  formulaText: {
    color: theme.color.actionPrimary,
    fontFamily: theme.font.family.bold,
    fontSize: theme.font.size.label,
    fontWeight: theme.font.weight.bold,
  },
  noticeContent: {
    gap: theme.space[2],
    paddingHorizontal: theme.space[5],
    paddingVertical: theme.space[5],
  },
  noticeHelper: {
    color: theme.color.textMuted,
    fontFamily: theme.font.family.regular,
    fontSize: theme.font.size.body,
    lineHeight: theme.font.size.body * theme.font.leading.normal,
  },
  noticeTitle: {
    color: theme.color.textStrong,
    fontFamily: theme.font.family.display,
    fontSize: theme.font.size.subhead,
  },
  rowDivider: {
    borderTopColor: theme.color.borderSubtle,
    borderTopWidth: 1,
  },
  sectionHeader: {
    gap: theme.space[2],
    paddingHorizontal: theme.space[5],
    paddingVertical: theme.space[4],
  },
  sectionHelper: {
    color: theme.color.textMuted,
    fontFamily: theme.font.family.regular,
    fontSize: theme.font.size.caption,
    lineHeight: theme.font.size.caption * theme.font.leading.normal,
  },
  sectionTitle: {
    color: theme.color.textStrong,
    fontFamily: theme.font.family.display,
    fontSize: theme.font.size.subhead,
  },

  splitAmount: {
    color: theme.color.textStrong,
    fontFamily: theme.font.family.semibold,
    fontSize: theme.font.size.caption,
    fontWeight: theme.font.weight.semibold,
  },
  splitList: {
    backgroundColor: theme.color.surfaceSunken,
    borderRadius: theme.radius.md,
    gap: theme.space[2],
    padding: theme.space[3],
  },
  splitName: {
    color: theme.color.textBody,
    fontFamily: theme.font.family.regular,
    fontSize: theme.font.size.caption,
  },
  splitRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: theme.space[3],
  },
});
