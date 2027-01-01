import { SettlementBookButton, type BookData } from '../../../../lib/trip-ui/SettlementBookButton';
import { type ReactNode, useCallback, useMemo, useRef, useState } from 'react';
import { Pressable, Share, StyleSheet, Text, View } from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { Check } from 'lucide-react-native';
import KakaoShareLink from 'react-native-kakao-share-link';

import type { DayExpenseListItem, GetTripSettlementResponse, ListTripExpensesResponse } from '@i-um/api-contract';

import { theme } from '../../../../lib/design';
import { ledgerSettlementColors } from '../../../../lib/design/ledger-settlement-colors';
import { createSettlementShareAction } from '../../../../lib/trips/settlement-share';
import { SettlementConclusions } from '../../../../lib/trip-ui/SettlementConclusions';
import { SettlementCopyButton } from '../../../../lib/trip-ui/SettlementCopyButton';
import { PersonalSettlementCopy } from '../../../../lib/trip-ui/PersonalSettlementCopy';
import { ConfirmationModal } from '../../../../lib/trip-ui/ConfirmationModal';
import { LedgerClosePanel } from '../../../../lib/trip-ui/LedgerClosePanel';
import { V3_SCREEN_PADDING, V3Button, V3Card } from '../../../../lib/trip-ui/SecondaryScreenRows';
import { FullExpenseRecovery } from '../../../../lib/trip-ui/FullExpenseRecovery';
import { TripScreen, TripStateCard } from '../../../../lib/trip-ui/TripScreenScaffold';
import { listTripExpenses } from '../../../../lib/trips/expense-api';
import {
  buildPersonalSettlementCopyViewModel,
  type PersonalSettlementCopyViewModel,
} from '../../../../lib/trips/personal-settlement-copy';
import { getTripSettlement } from '../../../../lib/trips/settlement-api';
import {
  buildKakaoSettlementRequestTemplate,
  buildSettlementRequestMessage,
  buildSettlementTransferViewModel,
  settlementTransferFailureState,
  type SettlementTransferFailureViewModel,
  type SettlementTransferViewModel,
} from '../../../../lib/trips/settlement';
import {
  buildSettlementReceiptViewModel,
  resolveLedgerClosed,
  type SettlementExcludedGroupViewModel,
  type SettlementExcludedRowViewModel,
  type SettlementReceiptCurrencySectionViewModel,
  type SettlementReceiptRowViewModel,
  type SettlementReceiptViewModel,
} from '../../../../lib/trips/settlement-receipt';
import { tripExpensesPath, tripSettlementDetailDeepLink, tripSettlementDetailPath } from '../../../../lib/trips/routes';
import { resolveTripShellDetail } from '../../../../lib/trips/trip-shell-detail';
import { useTripShellState } from '../../../../lib/trips/trip-shell-context';

const v3 = theme.color.v3;
const lc = ledgerSettlementColors;

type TripSettleState =
  | { status: 'loading' }
  | {
      status: 'settlement';
      book: BookData | null;
      tripName: string;
      viewModel: SettlementTransferViewModel;
      settlement: GetTripSettlementResponse;
      personal: PersonalSettlementCopyViewModel;
      loadVersion: number;
    }
  | { status: 'auth' }
  | { status: 'notFound' }
  | { status: 'error'; error: Extract<SettlementTransferFailureViewModel, { status: 'error' }> };

export default function TripSettleTabScreen() {
  const { tripId: tripIdParam } = useLocalSearchParams<{ tripId?: string | string[] }>();
  const tripId = Array.isArray(tripIdParam) ? tripIdParam[0] : tripIdParam;
  const shellState = useTripShellState();
  const [state, setState] = useState<TripSettleState>({ status: 'loading' });
  const loadCount = useRef(0);
  const [ledgerClosed, setLedgerClosed] = useState<boolean | null>(null);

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
      setState(settleShellFailureState(shellDetail.status));
      return;
    }

    setLedgerClosed(null);
    setState({ status: 'loading' });
    try {
      // The settlement response stays authoritative; the expense list only feeds receipt rows
      // and is allowed to fail without blocking transfers or sharing.
      const [settlement, expenses] = await Promise.all([
        getTripSettlement(tripId),
        listTripExpenses(tripId).then(flattenExpenses, () => null),
      ]);
      const tripName = shellDetail.detail.trip.name.trim() || '여행';
      setState({
        status: 'settlement',
        book: expenses ? { tripId, settlement, expenses } : null,
        tripName,
        viewModel: buildSettlementTransferViewModel({ settlement }),
        settlement,
        personal: buildPersonalSettlementCopyViewModel(settlement, tripName, expenses ?? []),
        loadVersion: ++loadCount.current,
      });
    } catch (error) {
      setState(settleFailureState(error));
    }
  }, [shellState, tripId]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  return (
    <TripScreen contentContainerStyle={styles.content}>
      {tripId && state.status !== 'auth' && state.status !== 'notFound' ? (
        <FullExpenseRecovery key={tripId} tripId={tripId} returnTo="settle" onSynced={load} />
      ) : null}
      {state.status === 'loading' ? <TripStateCard loading title="정산을 불러오는 중..." /> : null}
      {state.status === 'auth' ? (
        <TripStateCard
          primaryAction={{ label: '로그인하기', onPress: () => router.replace('/login') }}
          title="다시 로그인해주세요."
        />
      ) : null}
      {state.status === 'notFound' ? (
        <TripStateCard
          helper="삭제되었거나 접근할 수 없는 여행이에요."
          primaryAction={{ label: '홈으로', onPress: () => router.replace('/') }}
          title="여행을 찾을 수 없어요."
        />
      ) : null}
      {state.status === 'error' ? (
        <TripStateCard
          helper={state.error.helper}
          primaryAction={{ label: state.error.actionLabel, onPress: () => void load() }}
          title={state.error.title}
        />
      ) : null}
      {state.status === 'settlement' ? (
        <>
          {shellState?.status === 'success' && shellState.detail.trip.eventContext ? (
            <LedgerClosePanel
              eventId={shellState.detail.trip.eventContext.eventId}
              onClosed={setLedgerClosed}
              onClosing={() => setLedgerClosed(null)}
            />
          ) : null}
          <SettlementContent
            loadVersion={state.loadVersion}
            book={state.book}
            personal={state.personal}
            receipt={buildSettlementReceiptViewModel({
              settlement: state.settlement,
              expenses: state.book?.expenses ?? null,
              ledgerClosed:
                shellState?.status === 'success'
                  ? resolveLedgerClosed(
                      !!shellState.detail.trip.eventContext,
                      shellState.detail.trip.ledgerClosed,
                      ledgerClosed,
                    )
                  : null,
            })}
            tripId={tripId ?? ''}
            tripName={state.tripName}
            viewModel={state.viewModel}
          />
        </>
      ) : null}
    </TripScreen>
  );
}

function flattenExpenses(response: ListTripExpensesResponse): DayExpenseListItem[] {
  return [...response.tripExpenses, ...response.days.flatMap((day) => day.expenses)];
}

function SettlementContent({
  book,
  loadVersion,
  personal,
  receipt,
  tripId,
  tripName,
  viewModel,
}: {
  book: BookData | null;
  loadVersion: number;
  personal: PersonalSettlementCopyViewModel;
  receipt: SettlementReceiptViewModel;
  tripId: string;
  tripName: string;
  viewModel: SettlementTransferViewModel;
}) {
  const multiCurrency = receipt.sections.length > 1;
  return (
    <>
      {/* `.audit h1` is hidden while the share check is shown, matching the approved mock. */}
      {!receipt.canShare ? (
        <Text accessibilityRole="header" style={styles.heroTitle}>
          {receipt.hero.title}
        </Text>
      ) : null}
      {multiCurrency ? <Text style={styles.note}>{receipt.currencyNotice}</Text> : null}
      {!receipt.receiptsAvailable ? (
        <Text accessibilityLiveRegion="polite" style={styles.note}>
          지출 내역을 불러오지 못해 지출별 영수증은 숨겼어요. 정산 결과는 서버 계산 그대로예요.
        </Text>
      ) : null}

      {receipt.sections.map((section) => (
        <SettlementCurrencySection
          key={section.currency}
          multiCurrency={multiCurrency}
          receiptsAvailable={receipt.receiptsAvailable}
          section={section}
        />
      ))}

      {receipt.canShare ? (
        <SettlementRequestButton
          key={`share-${loadVersion}`}
          detailLink={tripSettlementDetailDeepLink(tripId)}
          personal={personal}
          tripName={tripName}
          viewModel={viewModel}
        />
      ) : (
        <>
          {receipt.emptyNotice ? <Text style={styles.note}>{receipt.emptyNotice}</Text> : null}
          <V3Button
            label="장부 확인하기"
            onPress={() => router.push(tripExpensesPath(tripId))}
            style={styles.auditButton}
            tone="plain"
          />
        </>
      )}
      {book ? <SettlementBookButton key={loadVersion} data={book} /> : null}
      {receipt.sections.length > 0 ? (
        <Pressable
          accessibilityRole="button"
          hitSlop={8}
          onPress={() => router.push(tripSettlementDetailPath(tripId))}
          style={styles.detailLink}
        >
          <Text style={styles.detailLinkText}>정산 장부 상세 보기 ›</Text>
        </Pressable>
      ) : null}
    </>
  );
}

function SettlementCurrencySection({
  multiCurrency,
  receiptsAvailable,
  section,
}: {
  multiCurrency: boolean;
  receiptsAvailable: boolean;
  section: SettlementReceiptCurrencySectionViewModel;
}) {
  const excludedOnly = section.receipts.length === 0 && section.excludedGroup;
  return (
    <>
      {multiCurrency ? <Text style={styles.sectionTitle}>{section.currency}</Text> : null}
      <SettlementConclusions
        currency={section.currency}
        people={section.people}
        transfers={section.transfers}
        receipts={receiptsAvailable ? section.receipts : null}
      />
      <V3Card style={styles.auditCard}>
        {section.basisRows.map((row, index) => (
          <View key={row.key} style={styles.line}>
            <Text style={[styles.lineLabel, index === section.basisRows.length - 1 ? styles.bold : null]}>
              {row.label}
            </Text>
            <Text style={styles.amountText}>{row.amountLabel}</Text>
          </View>
        ))}
      </V3Card>

      {section.receipts.length > 0 ? (
        <>
          <Text accessibilityRole="header" style={styles.sectionTitle}>
            공동 지출 · 정산 포함
          </Text>
          <V3Card style={styles.auditCard}>
            {section.receipts.map((row, index) => (
              <ReceiptDetails first={index === 0} key={row.id} row={row} />
            ))}
          </V3Card>
        </>
      ) : null}

      {section.receipts.length > 0 && section.excludedGroup ? (
        <V3Card style={styles.auditCard}>
          <ExcludedGroupDetails group={section.excludedGroup} />
        </V3Card>
      ) : null}

      {excludedOnly && section.excludedGroup ? (
        <>
          <Text accessibilityRole="header" style={styles.sectionTitle}>
            제외 내역
          </Text>
          <V3Card style={styles.auditCard}>
            {section.excludedGroup.rows.map((row, index) => (
              <ExcludedDetails first={index === 0} key={row.id} row={row} />
            ))}
          </V3Card>
        </>
      ) : null}
    </>
  );
}

/** `details > summary`: ▶/▼ title with the amount on the right, expanding a `.slip` receipt. */
function Details({
  accessibilityHint,
  accessibilityLabel,
  amountLabel,
  children,
  first,
  title,
}: {
  accessibilityHint: string;
  accessibilityLabel: string;
  amountLabel: string;
  children: ReactNode;
  first: boolean;
  title: string;
}) {
  const [expanded, setExpanded] = useState(false);
  return (
    <View style={first ? null : styles.detailsDivider}>
      <Pressable
        accessibilityHint={accessibilityHint}
        accessibilityLabel={accessibilityLabel}
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        onPress={() => setExpanded((value) => !value)}
        style={styles.summary}
      >
        <Text style={styles.marker}>{expanded ? '▼' : '▶'}</Text>
        <Text numberOfLines={1} style={styles.summaryTitle}>
          {title}
        </Text>
        <Text style={styles.summaryAmount}>{amountLabel}</Text>
      </Pressable>
      {expanded ? <View style={styles.slip}>{children}</View> : null}
    </View>
  );
}

function ReceiptDetails({ first, row }: { first: boolean; row: SettlementReceiptRowViewModel }) {
  return (
    <Details
      accessibilityHint="결제자와 각자 부담한 금액을 펼쳐 봅니다."
      accessibilityLabel={`${row.title}, ${row.amountLabel}, ${row.payerName} 결제`}
      amountLabel={row.amountLabel}
      first={first}
      title={row.title}
    >
      <SlipLine header label="결제자" value={row.payerName} />
      {row.shareRows.map((share, index) => (
        <SlipLine key={`${row.id}-${index}-${share.displayName}`} label={share.displayName} value={share.amountLabel} />
      ))}
      <SlipLine label="분담 합계" total value={row.shareTotalLabel} />
    </Details>
  );
}

function ExcludedGroupDetails({ group }: { group: SettlementExcludedGroupViewModel }) {
  return (
    <Details
      accessibilityHint="정산에서 제외한 지출을 펼쳐 봅니다."
      accessibilityLabel={`${group.title} ${group.countLabel}, ${group.amountLabel}`}
      amountLabel={group.amountLabel}
      first
      title={group.title}
    >
      {group.rows.map((row) => (
        <SlipLine
          key={row.id}
          label={`${row.title} · ${row.payerName} 결제`}
          value={`${row.kindLabel} · ${row.amountLabel}`}
        />
      ))}
    </Details>
  );
}

function ExcludedDetails({ first, row }: { first: boolean; row: SettlementExcludedRowViewModel }) {
  return (
    <Details
      accessibilityHint="결제자와 정산 반영 금액을 펼쳐 봅니다."
      accessibilityLabel={`${row.title}, ${row.amountLabel}, ${row.payerName} 결제, ${row.kindLabel}`}
      amountLabel={row.amountLabel}
      first={first}
      title={row.title}
    >
      <SlipLine header label="결제자" value={row.payerName} />
      <SlipLine label={row.dateLabel} value={row.kindLabel} />
      <SlipLine label="정산 반영" total value={row.settledAmountLabel} />
    </Details>
  );
}

function SlipLine({
  header = false,
  label,
  total = false,
  value,
}: {
  header?: boolean;
  label: string;
  total?: boolean;
  value: string;
}) {
  const tone = header ? styles.slipHeader : total ? styles.slipTotal : null;
  return (
    <>
      {total ? <DashedRule /> : null}
      <View style={[styles.slipLine, header ? styles.slipHeaderLine : null]}>
        <Text numberOfLines={1} style={[styles.slipLabel, tone]}>
          {label}
        </Text>
        <Text style={[styles.slipValue, tone]}>{value}</Text>
      </View>
      {header ? <DashedRule /> : null}
    </>
  );
}

/** Android draws dashed borders only on full outlines, so clip a dashed box to a 1dp rule. */
function DashedRule() {
  return (
    <View style={styles.dashClip}>
      <View style={styles.dash} />
    </View>
  );
}

function SettlementRequestButton({
  detailLink,
  personal,
  tripName,
  viewModel,
}: {
  detailLink: string;
  personal: PersonalSettlementCopyViewModel;
  tripName: string;
  viewModel: SettlementTransferViewModel;
}) {
  const message = buildSettlementRequestMessage(viewModel, tripName, detailLink);
  const disabled = viewModel.requestAction.disabled || !message;
  const [sharing, setSharing] = useState(false);
  const [shareError, setShareError] = useState(false);
  const [previewVisible, setPreviewVisible] = useState(false);
  // Reset on every reload: the parent remounts this component with a new key.
  const [confirmed, setConfirmed] = useState(false);
  const previewDisabled = disabled || !confirmed;
  const lock = useRef(false);
  const share = useMemo(
    () =>
      createSettlementShareAction({
        kakao: (text) => KakaoShareLink.sendText(buildKakaoSettlementRequestTemplate(text)),
        system: async (text) => {
          const result = await Share.share({ message: text });
          return result.action === Share.dismissedAction ? 'dismissed' : 'opened';
        },
      }),
    [],
  );

  const handleShare = async () => {
    if (!message || lock.current) return;
    lock.current = true;
    setSharing(true);
    setShareError(false);
    try {
      const outcome = await share(message);
      setShareError(outcome === 'failed');
    } finally {
      lock.current = false;
      setSharing(false);
      setPreviewVisible(false);
    }
  };

  // Opening the preview never shares; only the modal's explicit 정산 내역 공유 action does.
  const openPreview = () => {
    if (!previewDisabled) setPreviewVisible(true);
  };

  return (
    <View>
      <Pressable
        accessibilityLabel="정산의 지출과 분담 내역을 확인했어요"
        accessibilityRole="checkbox"
        accessibilityState={{ checked: confirmed, disabled }}
        disabled={disabled}
        onPress={() => setConfirmed((value) => !value)}
        style={styles.tick}
      >
        <View style={[styles.tickBox, confirmed ? styles.tickBoxChecked : null]}>
          {confirmed ? <Check color={v3.button.onPrimary} size={14} strokeWidth={3} /> : null}
        </View>
        <Text style={styles.tickLabel}>정산의 지출과 분담 내역을 확인했어요</Text>
      </Pressable>
      <Pressable
        accessibilityLabel={disabled ? '공유할 정산 내역이 없어요.' : '최종 내역 미리보기'}
        accessibilityRole="button"
        accessibilityState={{ disabled: previewDisabled }}
        disabled={previewDisabled}
        onPress={openPreview}
        style={({ pressed }) => [
          styles.previewButton,
          previewDisabled ? styles.previewButtonDisabled : null,
          pressed ? styles.pressed : null,
        ]}
      >
        <Text style={[styles.previewButtonText, previewDisabled ? styles.previewButtonTextDisabled : null]}>
          최종 내역 미리보기
        </Text>
      </Pressable>
      <SettlementCopyButton disabled={previewDisabled} message={message} />
      <PersonalSettlementCopy disabled={previewDisabled} viewModel={personal} />
      {shareError ? (
        <Text accessibilityLiveRegion="polite" style={styles.shareError}>
          공유 화면을 열지 못했어요. 미리보기에서 다시 공유해주세요.
        </Text>
      ) : null}
      <ConfirmationModal
        cancelLabel="취소"
        confirmDisabled={!message}
        confirmLabel="정산 내역 공유"
        confirmLoading={sharing}
        confirmLoadingLabel="공유 준비 중..."
        message={message ?? ''}
        onCancel={() => {
          if (!sharing) setPreviewVisible(false);
        }}
        onConfirm={() => void handleShare()}
        title="정산 내역 미리보기"
        visible={previewVisible && Boolean(message)}
      />
    </View>
  );
}

function settleShellFailureState(status: 'auth' | 'notFound' | 'error'): TripSettleState {
  if (status === 'error') {
    return {
      status: 'error',
      error: {
        status: 'error',
        title: '정산을 불러오지 못했어요.',
        helper: '잠시 후 다시 시도해주세요.',
        actionLabel: '다시 시도',
      },
    };
  }
  return { status };
}

function settleFailureState(error: unknown): TripSettleState {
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
  amountText: {
    color: v3.ink,
    fontFamily: theme.font.family.bold,
    fontSize: 14,
    fontVariant: ['tabular-nums'],
    fontWeight: theme.font.weight.bold,
  },
  auditButton: {
    height: 46,
    marginVertical: 2,
  },
  auditCard: {
    borderRadius: 16,
    marginVertical: 3,
    paddingHorizontal: 12,
    paddingVertical: 4,
  },
  bold: {
    fontFamily: theme.font.family.bold,
    fontWeight: theme.font.weight.bold,
  },
  content: {
    alignItems: 'stretch',
    gap: 0,
    paddingBottom: theme.space[8],
    paddingHorizontal: V3_SCREEN_PADDING,
    paddingTop: 14,
  },
  dash: {
    borderColor: lc.slipRule,
    borderRadius: 1,
    borderStyle: 'dashed',
    borderWidth: 1,
    height: 2,
  },
  dashClip: {
    height: 1,
    overflow: 'hidden',
  },
  detailLink: {
    alignSelf: 'center',
    justifyContent: 'center',
    minHeight: theme.layout.tapMin,
  },
  detailLinkText: {
    color: v3.muted,
    fontFamily: theme.font.family.regular,
    fontSize: 14,
  },
  detailsDivider: {
    borderTopColor: lc.detailsRule,
    borderTopWidth: 1,
  },
  heroTitle: {
    color: v3.ink,
    fontFamily: theme.font.family.display,
    fontSize: 23,
    lineHeight: 29,
    marginBottom: 8,
  },
  line: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 12,
    justifyContent: 'space-between',
    minHeight: 25,
  },
  lineLabel: {
    color: v3.ink,
    flexShrink: 1,
    fontFamily: theme.font.family.regular,
    fontSize: 14,
  },
  marker: {
    color: v3.ink,
    fontSize: 11,
    width: 16,
  },
  note: {
    color: v3.muted,
    fontFamily: theme.font.family.regular,
    fontSize: 13,
    lineHeight: 18,
    marginVertical: 8,
    textAlign: 'center',
  },
  pressed: {
    opacity: 0.72,
  },
  previewButton: {
    alignItems: 'center',
    backgroundColor: v3.button.primary,
    borderRadius: 15,
    height: 46,
    justifyContent: 'center',
    marginVertical: 2,
  },
  previewButtonDisabled: {
    backgroundColor: lc.disabledButton.bg,
  },
  previewButtonText: {
    color: v3.button.onPrimary,
    fontFamily: theme.font.family.bold,
    fontSize: 16,
    fontWeight: theme.font.weight.bold,
  },
  previewButtonTextDisabled: {
    color: lc.disabledButton.fg,
  },
  sectionTitle: {
    color: v3.ink,
    fontFamily: theme.font.family.display,
    fontSize: 17,
    lineHeight: 21,
    marginBottom: 2,
    marginTop: 6,
  },
  shareError: {
    color: v3.accent,
    fontFamily: theme.font.family.regular,
    fontSize: 13,
    marginTop: 6,
    textAlign: 'center',
  },
  slip: {
    backgroundColor: lc.slip,
    borderRadius: 10,
    marginBottom: 9,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  slipHeader: {
    color: lc.slipHeader,
  },
  slipHeaderLine: {
    paddingBottom: 1,
  },
  slipLabel: {
    color: v3.ink,
    flexShrink: 1,
    fontFamily: theme.font.family.regular,
    fontSize: 14,
  },
  slipLine: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 12,
    justifyContent: 'space-between',
    minHeight: 25,
  },
  slipTotal: {
    color: lc.slipTotal,
    fontFamily: theme.font.family.bold,
    fontWeight: theme.font.weight.bold,
  },
  slipValue: {
    color: v3.ink,
    fontFamily: theme.font.family.bold,
    fontSize: 14,
    fontVariant: ['tabular-nums'],
    fontWeight: theme.font.weight.bold,
  },
  summary: {
    alignItems: 'center',
    flexDirection: 'row',
    minHeight: 44,
  },
  summaryAmount: {
    color: v3.ink,
    fontFamily: theme.font.family.bold,
    fontSize: 15,
    fontVariant: ['tabular-nums'],
    fontWeight: theme.font.weight.bold,
  },
  summaryTitle: {
    color: v3.ink,
    flex: 1,
    fontFamily: theme.font.family.regular,
    fontSize: 15,
    marginRight: 12,
  },
  tick: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 7,
    minHeight: 44,
  },
  tickBox: {
    alignItems: 'center',
    borderColor: lc.tick,
    borderRadius: 4,
    borderWidth: 2,
    height: 19,
    justifyContent: 'center',
    width: 19,
  },
  tickBoxChecked: {
    backgroundColor: lc.tick,
  },
  tickLabel: {
    color: lc.tickLabel,
    flexShrink: 1,
    fontFamily: theme.font.family.regular,
    fontSize: 14,
  },
});
