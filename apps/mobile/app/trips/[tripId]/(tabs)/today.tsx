import { useState } from 'react';
import { ActivityIndicator, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';

import { Card, ListRow, PrimaryButton, SecondaryButton, theme } from '../../../../lib/design';
import { BottomSheet } from '../../../../lib/trip-ui/BottomSheet';
import { NextPlaceHeroCard } from '../../../../lib/trip-ui/NextPlaceHeroCard';
import {
  QuickExpenseForm,
  type QuickExpenseDraft,
  type QuickExpenseSubmitPayload,
} from '../../../../lib/trip-ui/QuickExpenseForm';
import { TodaySpendCard } from '../../../../lib/trip-ui/TodaySpendCard';
import { V3_SCREEN_PADDING } from '../../../../lib/trip-ui/SecondaryScreenRows';
import { TripScreen, TripStateCard } from '../../../../lib/trip-ui/TripScreenScaffold';
import { openTodayFlightBoardingPass, type TodayFlightCardViewModel } from '../../../../lib/flights/today';
import { openMyFlightBoardingPass } from '../../../../lib/flights/flight-api';
import {
  type QuickExpenseOverlayState,
  type QuickExpenseRecoveryItem,
  useTripTodayController,
} from '../../../../lib/trip-ui/useTripTodayController';
import { buildQuickExpenseViewModel, type QuickExpenseRouteTarget } from '../../../../lib/trips/quick-expense';
import {
  type TodayAction,
  type TodayExecutionViewModel,
  type TodayNavigateAction,
  type TodayRestoreAction,
  type TodaySkippedPlacesSectionViewModel,
} from '../../../../lib/trips/today-execution';
import {
  buildTodayRoutePreviewSummaryHeroChip,
  type TodayRoutePreviewSummaryState,
} from '../../../../lib/trips/today-route-preview';
import { type TodaySpendSummaryViewModel } from '../../../../lib/trips/today-spend';
import {
  type TripTabUnavailableViewModel,
  type TripTodayStatusLandingViewModel,
} from '../../../../lib/trips/trip-tabs';
import { tripFlightDetailPath } from '../../../../lib/trips/routes';
import { formatKoreanDateLabel } from '../../../../lib/trips/korean-date-label';
import { formatTripDayOrdinal } from '../../../../lib/trips/today-hero';
import type { TodayJourney } from '../../../../lib/trips/today-journey';
import { TodayDirectionsJumpSheet } from '../../../../lib/trip-ui/TodayDirectionsJumpSheet';
import { buildTodayDirectionsJumpRows } from '../../../../lib/trips/today-directions-jump';
import { getScheduleItems } from '../../../../lib/trips/day-itinerary';
import type { GetDayScheduleItemsResponse } from '@i-um/api-contract';

export default function TripTodayTabScreen() {
  const { tripId: tripIdParam } = useLocalSearchParams<{ tripId?: string | string[] }>();
  const tripId = Array.isArray(tripIdParam) ? tripIdParam[0] : tripIdParam;
  const {
    actionMessage,
    closeQuickExpenseOverlay,
    editFailedQuickExpense,
    goHome,
    goToLogin,
    load,
    openQuickExpenseOverlay,
    pendingItemId,
    quickExpenseState,
    retryQuickExpenseSync,
    routePreviewState,
    runAction,
    saveQuickExpenseOverlayDraft,
    state,
    submitQuickExpenseOverlay,
    deleteFailedQuickExpense,
  } = useTripTodayController();

  const flightCard = 'flightCard' in state ? state.flightCard : null;

  return (
    <TripScreen contentContainerStyle={styles.v3Content}>
      {state.status === 'loading' ? <TripStateCard loading title="오늘 일정을 불러오는 중..." /> : null}
      {flightCard && tripId ? <TodayFlightCard card={flightCard} tripId={tripId} /> : null}
      {state.status === 'auth' ? (
        <TripStateCard primaryAction={{ label: '로그인하기', onPress: goToLogin }} title="다시 로그인해주세요." />
      ) : null}
      {state.status === 'notFound' ? (
        <TripStateCard
          helper="삭제되었거나 접근할 수 없는 여행이에요."
          primaryAction={{ label: '홈으로', onPress: goHome }}
          title="여행을 찾을 수 없어요."
        />
      ) : null}
      {state.status === 'error' ? (
        <TripStateCard
          helper="잠시 후 다시 시도해주세요."
          primaryAction={{ label: '다시 시도', onPress: () => void load() }}
          title="오늘 일정을 불러올 수 없어요."
        />
      ) : null}
      {state.status === 'unavailable' ? <UnavailableState viewModel={state.viewModel} /> : null}
      {state.status === 'statusLanding' ? <TodayStatusLandingCard viewModel={state.viewModel} /> : null}
      {state.status === 'ready' ? (
        <TodayReadyContent
          actionMessage={actionMessage}
          failedQuickExpenses={state.quickExpenseFailedItems}
          onAction={(action) => void runAction(action)}
          onDeleteFailedQuickExpense={(itemId) => void deleteFailedQuickExpense(itemId)}
          onEditFailedQuickExpense={(itemId) => void editFailedQuickExpense(itemId)}
          journey={state.journey}
          itinerary={state.itinerary}
          pendingItemId={pendingItemId}
          onRetryQuickExpenseSync={(itemId) => void retryQuickExpenseSync(itemId)}
          routePreviewState={routePreviewState}
          spendSummary={state.spendSummary}
          quickExpenseSyncSummary={state.quickExpenseSyncSummary}
          viewModel={state.viewModel}
        />
      ) : null}

      <QuickExpenseOverlaySheet
        onClose={closeQuickExpenseOverlay}
        onRetry={(target) => void openQuickExpenseOverlay(target)}
        onDraftChange={saveQuickExpenseOverlayDraft}
        onSubmit={(payload) => void submitQuickExpenseOverlay(payload)}
        state={quickExpenseState}
      />
    </TripScreen>
  );
}

function TodayFlightCard({ card, tripId }: { card: TodayFlightCardViewModel; tripId: string }) {
  const [opening, setOpening] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const handlePrimaryAction = async () => {
    if (card.primaryActionKind === 'routeToDetail') {
      router.push(tripFlightDetailPath(tripId, card.flightId));
      return;
    }
    if (opening) {
      return;
    }
    setOpening(true);
    setFeedback(null);
    try {
      await openTodayFlightBoardingPass({
        tripId,
        flightId: card.flightId,
        openBoardingPass: openMyFlightBoardingPass,
        openUrl: (url) => Linking.openURL(url),
      });
    } catch {
      setFeedback('탑승권을 열 수 없어요. 잠시 후 다시 시도해주세요.');
    } finally {
      setOpening(false);
    }
  };

  return (
    <Card>
      <Text style={styles.eyebrow}>오늘 항공편</Text>
      <Text style={styles.cardTitle}>{card.title}</Text>
      <View style={styles.flightRoutePanel}>
        <FlightEndpoint endpoint={card.departure} />
        <View style={styles.flightConnector}>
          <Text style={styles.flightConnectorText}>→</Text>
        </View>
        <FlightEndpoint endpoint={card.arrival} />
      </View>
      <Text style={styles.cardHelper}>각 공항 현지 시간 기준이에요.</Text>
      <PrimaryButton
        label={card.actionLabel}
        loading={opening}
        loadingLabel="여는 중..."
        onPress={() => void handlePrimaryAction()}
      />
      {feedback ? <Text style={styles.flightFeedback}>{feedback}</Text> : null}
    </Card>
  );
}

function FlightEndpoint({ endpoint }: { endpoint: TodayFlightCardViewModel['departure'] }) {
  return (
    <View style={styles.flightEndpoint}>
      <Text style={styles.flightEndpointRole}>{endpoint.roleLabel}</Text>
      <Text style={styles.flightAirport}>{endpoint.airportLabel}</Text>
      <Text style={styles.flightTime}>{endpoint.timeLabel}</Text>
      <Text style={styles.flightDate}>{endpoint.dateLabel}</Text>
    </View>
  );
}

function TodayReadyContent({
  actionMessage,
  onAction,
  journey,
  itinerary,
  pendingItemId,
  failedQuickExpenses,
  onDeleteFailedQuickExpense,
  onEditFailedQuickExpense,
  onRetryQuickExpenseSync,
  routePreviewState,
  spendSummary,
  quickExpenseSyncSummary,
  viewModel,
}: {
  viewModel: TodayExecutionViewModel;
  spendSummary: TodaySpendSummaryViewModel;
  quickExpenseSyncSummary: { pendingCount: number; failedCount: number };
  failedQuickExpenses: QuickExpenseRecoveryItem[];
  actionMessage: string | null;
  pendingItemId: string | null;
  routePreviewState: TodayRoutePreviewSummaryState;
  onAction: (action: TodayAction) => void;
  onDeleteFailedQuickExpense: (itemId: string) => void;
  onEditFailedQuickExpense: (itemId: string) => void;
  onRetryQuickExpenseSync: (itemId?: string) => void;
  journey: TodayJourney;
  itinerary: GetDayScheduleItemsResponse;
}) {
  const [directionsSheetOpen, setDirectionsSheetOpen] = useState(false);
  return (
    <>
      {actionMessage ? (
        <Card>
          <Text accessibilityLiveRegion="polite" style={styles.message}>
            {actionMessage}
          </Text>
        </Card>
      ) : null}
      {viewModel.status === 'success' ? (
        <NextPlaceHeroCard
          arriving={pendingItemId === viewModel.arrivalAction.itemId}
          busy={pendingItemId !== null}
          dateLabel={`${formatKoreanDateLabel(viewModel.formattedDate.replace(/\./g, '-'))} · ${formatTripDayOrdinal(viewModel.dayLabel)}`}
          recent={journey.recent}
          following={journey.following}
          lodging={{
            name: viewModel.lodgingNavigationAction.action?.destination.placeName ?? null,
            onAssign: () => onAction(viewModel.primaryAction),
            onNavigate: viewModel.lodgingNavigationAction.action
              ? () => {
                  const action = viewModel.lodgingNavigationAction.action;
                  if (action) onAction(action);
                }
              : null,
          }}
          onArrive={() => onAction(viewModel.arrivalAction)}
          navigationAvailable={hasExactDestination(viewModel.nextPlace.navigationAction)}
          onNavigate={() => {
            if (viewModel.nextPlace.navigationAction.label) {
              onAction(viewModel.nextPlace.navigationAction);
            }
          }}
          onSkip={() => onAction(viewModel.skipAction)}
          place={{
            address: viewModel.nextPlace.address,
            legText: viewModel.nextPlace.placeTypeLabel,
            name: viewModel.nextPlace.placeName,
            order: viewModel.nextPlace.order,
            type: viewModel.nextPlace.placeType,
          }}
          routeChip={buildTodayRoutePreviewSummaryHeroChip(
            routePreviewState,
            viewModel.nextPlace.navigationAction.travelMode,
          )}
        />
      ) : null}
      {viewModel.status === 'success' &&
      getScheduleItems(itinerary).some(
        (item) => !item.arrivedAt && !item.skippedAt && item.id !== viewModel.nextPlace.itemId,
      ) ? (
        <>
          <Pressable
            accessibilityHint="남은 일정 목록을 열어요."
            accessibilityRole="button"
            hitSlop={8}
            onPress={() => setDirectionsSheetOpen(true)}
            style={styles.directionsJumpLink}
          >
            <Text style={styles.directionsJumpLinkText}>다른 장소로 길찾기</Text>
          </Pressable>
          <TodayDirectionsJumpSheet
            onClose={() => setDirectionsSheetOpen(false)}
            onNavigate={(action) => onAction(action)}
            rows={
              directionsSheetOpen
                ? buildTodayDirectionsJumpRows({
                    scheduleItems: getScheduleItems(itinerary),
                    provider: viewModel.nextPlace.navigationAction.provider,
                    travelMode: viewModel.nextPlace.navigationAction.travelMode,
                  })
                : []
            }
            visible={directionsSheetOpen}
          />
        </>
      ) : null}

      {viewModel.status === 'emptyItinerary' || viewModel.status === 'recoverNeeded' ? (
        <Card>
          <Text style={styles.eyebrow}>
            {viewModel.dayLabel} · {viewModel.formattedDate}
          </Text>
          <Text style={styles.cardTitle}>{viewModel.title}</Text>
          <Text style={styles.cardHelper}>{viewModel.helper}</Text>
          <PrimaryButton label={viewModel.primaryAction.label} onPress={() => onAction(viewModel.primaryAction)} />
        </Card>
      ) : null}

      {viewModel.status === 'completed' ? (
        <Card>
          <Text style={styles.eyebrow}>
            {viewModel.dayLabel} · {viewModel.formattedDate}
          </Text>
          <Text style={styles.cardTitle}>{viewModel.title}</Text>
          <Text style={styles.cardHelper}>{viewModel.helper}</Text>
          <PrimaryButton label={viewModel.primaryAction.label} onPress={() => onAction(viewModel.primaryAction)} />
        </Card>
      ) : null}

      {'lodgingNavigationAction' in viewModel && viewModel.status !== 'success' ? (
        <Card>
          <Text style={styles.eyebrow}>오늘의 숙소</Text>
          {viewModel.lodgingNavigationAction.action ? (
            <SecondaryButton
              label={`${viewModel.lodgingNavigationAction.action.destination.placeName} · 숙소 길찾기`}
              onPress={() => {
                const action = viewModel.lodgingNavigationAction.action;
                if (action) onAction(action);
              }}
            />
          ) : (
            <Text style={styles.cardHelper}>{viewModel.lodgingNavigationAction.helper}</Text>
          )}
        </Card>
      ) : null}

      {viewModel.status === 'retryableError' ||
      viewModel.status === 'unavailable' ||
      viewModel.status === 'noOngoingTrip' ? (
        <TripStateCard
          helper={viewModel.helper}
          primaryAction={{ label: viewModel.primaryAction.label, onPress: () => onAction(viewModel.primaryAction) }}
          secondaryAction={
            'secondaryAction' in viewModel && viewModel.secondaryAction
              ? { label: viewModel.secondaryAction.label, onPress: () => onAction(viewModel.secondaryAction!) }
              : undefined
          }
          title={viewModel.title}
        />
      ) : null}

      {'skippedSection' in viewModel && viewModel.skippedSection ? (
        <SkippedPlacesSection
          onRestore={(action) => onAction(action)}
          pendingItemId={pendingItemId}
          section={viewModel.skippedSection}
        />
      ) : null}

      {journey.groups.length ? (
        <Card>
          <Text accessibilityRole="header" style={styles.cardTitle}>
            오늘의 발자취
          </Text>
          {journey.groups.map((group) => (
            <View key={group.id ?? 'unassigned'} style={styles.sectionHeader}>
              <Text style={styles.cardTitle}>{group.name}</Text>
              <Text style={styles.cardHelper}>
                {[group.status, `지출 ${group.expenses.length}건`, group.subtotal].filter(Boolean).join(' · ')}
              </Text>
              {group.expenses.map((e) => (
                <Text key={e.id} style={styles.message}>
                  {e.title} · {e.publicFund ? '공금' : '일반'} · {e.amount}
                </Text>
              ))}
            </View>
          ))}
        </Card>
      ) : null}
      {viewModel.status === 'success' || viewModel.status === 'completed' ? (
        <TodaySpendCard
          addLabel={spendSummary.actionLabel}
          additionalAmountLabels={spendSummary.additionalTotals.map((total) => total.amountLabel)}
          currency={spendSummary.primaryTotal.currency}
          excludedPublicFundLabel={spendSummary.excludedPublicFundSummary?.label ?? null}
          myPublicFundSpendLabel={spendSummary.mySpend.publicFund.amountLabel}
          myRegularSpendLabel={spendSummary.mySpend.regular.amountLabel}
          mySpendLabel={spendSummary.mySpend.total.amountLabel}
          needsReviewCount={spendSummary.needsReviewCount}
          failedSyncCount={quickExpenseSyncSummary.failedCount}
          publicFundTotalLabel={spendSummary.composition.publicFund.amountLabel}
          regularTotalLabel={spendSummary.composition.regular.amountLabel}
          settlementHelper={spendSummary.settlementSnapshot.helper}
          settlementTitle={spendSummary.settlementSnapshot.title}
          onPressAdd={() =>
            onAction({ kind: 'route', label: spendSummary.actionLabel, route: spendSummary.actionRoute })
          }
          onPressRetryFailed={onRetryQuickExpenseSync}
          pendingSyncCount={quickExpenseSyncSummary.pendingCount}
          totalAmount={spendSummary.primaryTotal.amountMinor}
          totalAmountLabel={spendSummary.primaryTotal.amountLabel}
        />
      ) : null}

      {failedQuickExpenses.length > 0 ? (
        <FailedQuickExpensesCard
          items={failedQuickExpenses}
          onDelete={onDeleteFailedQuickExpense}
          onEdit={onEditFailedQuickExpense}
          onRetry={onRetryQuickExpenseSync}
        />
      ) : null}
    </>
  );
}

/** Directions need real coordinates; a name/address text search could open the wrong place. */
function hasExactDestination(action: TodayNavigateAction): boolean {
  return Boolean(action.label) && typeof action.destination.latitude === 'number';
}

function FailedQuickExpensesCard({
  items,
  onDelete,
  onEdit,
  onRetry,
}: {
  items: QuickExpenseRecoveryItem[];
  onDelete: (itemId: string) => void;
  onEdit: (itemId: string) => void;
  onRetry: (itemId: string) => void;
}) {
  return (
    <Card>
      <View style={styles.sectionHeader}>
        <Text style={styles.errorTitle}>저장 실패 지출 확인이 필요해요.</Text>
        <Text style={styles.cardHelper}>
          기기에 보관되어 있어요. 다시 저장하거나, 수정해서 저장하거나, 삭제할 수 있어요.
        </Text>
      </View>
      {items.map((item, index) => (
        <View key={item.id} style={[styles.failedExpenseItem, index === 0 ? styles.failedExpenseItemFirst : null]}>
          <View style={styles.failedExpenseCopy}>
            <Text style={styles.cardTitle}>{item.amountLabel}</Text>
            {item.lastError ? <Text style={styles.cardHelper}>{item.lastError}</Text> : null}
          </View>
          <View style={styles.failedExpenseActions}>
            <SecondaryButton label="다시 시도" onPress={() => onRetry(item.id)} style={styles.failedExpenseButton} />
            <SecondaryButton label="수정" onPress={() => onEdit(item.id)} style={styles.failedExpenseButton} />
            <SecondaryButton label="삭제" onPress={() => onDelete(item.id)} style={styles.failedExpenseButton} />
          </View>
        </View>
      ))}
    </Card>
  );
}

function QuickExpenseOverlaySheet({
  onClose,
  onDraftChange,
  onRetry,
  onSubmit,
  state,
}: {
  state: QuickExpenseOverlayState;
  onClose: () => void;
  onDraftChange: (draft: QuickExpenseDraft) => void;
  onRetry: (target: QuickExpenseRouteTarget) => void;
  onSubmit: (payload: QuickExpenseSubmitPayload) => void;
}) {
  const isReady = state.status === 'ready' || state.status === 'saving';
  const viewModel = isReady
    ? buildQuickExpenseViewModel({
        amountInput: '',
        currency: state.currency,
        itinerary: state.itinerary,
        participants: state.participants,
        selectedItemId: state.selectedItemId,
        selectedSplitParticipantIds: state.selectedSplitParticipantIds,
        shouldChooseItem: state.selectedItemId === null,
      })
    : null;

  return (
    <BottomSheet scrollable onClose={onClose} visible={state.status !== 'idle'}>
      <View style={styles.quickExpenseSheetBody}>
        <View style={styles.quickExpenseSheetHeader}>
          <Text style={styles.cardTitle}>지출 등록</Text>
          <Text style={styles.cardHelper}>오늘 화면을 떠나지 않고 금액과 결제자를 입력해요.</Text>
        </View>

        {state.status === 'loading' ? (
          <View style={styles.quickExpenseStatusBox}>
            <ActivityIndicator color={theme.color.primary} />
            <Text style={styles.message}>지출 등록 정보를 불러오는 중...</Text>
          </View>
        ) : null}

        {state.status === 'error' ? (
          <View style={styles.quickExpenseStatusBox}>
            <Text style={styles.errorTitle}>지출 등록을 열 수 없어요.</Text>
            <Text style={styles.message}>{state.message}</Text>
            <PrimaryButton label="다시 시도" onPress={() => onRetry(state.target)} />
            <SecondaryButton label="닫기" onPress={onClose} />
          </View>
        ) : null}

        {isReady && viewModel ? (
          <QuickExpenseForm
            currency={state.currency}
            errorMessage={state.errorMessage}
            initialDraft={quickExpenseFormInitialDraft(state)}
            itemOptions={viewModel.itemOptions.map((item) => ({
              id: item.itemId,
              label: `${item.orderLabel}. ${item.placeName}`,
              helper: `${item.placeTypeLabel} · ${item.address}`,
            }))}
            onCancel={onClose}
            onChange={onDraftChange}
            onSave={onSubmit}
            participantOptions={viewModel.payerOptions.map((participant) => ({
              id: participant.participantId,
              name: participant.displayName,
            }))}
            submitting={state.status === 'saving'}
            tripId={state.target.tripId}
          />
        ) : null}
      </View>
    </BottomSheet>
  );
}

function quickExpenseFormInitialDraft(
  state: Extract<QuickExpenseOverlayState, { status: 'ready' | 'saving' }>,
): Partial<QuickExpenseDraft> {
  return {
    amountInput: state.draft?.amountInput,
    itemId: state.selectedItemId,
    payerParticipantId: state.payerParticipantId,
    splitMode: state.draft?.splitMode,
    splitParticipantIds: state.selectedSplitParticipantIds,
    memoInput: state.draft?.memoInput,
    paymentMethod: state.paymentMethod,
    expenseKind: state.draft?.expenseKind ?? state.expenseKind,
    includeInSettlement: state.draft?.includeInSettlement ?? state.includeInSettlement,
  };
}

function SkippedPlacesSection({
  onRestore,
  pendingItemId,
  section,
}: {
  section: TodaySkippedPlacesSectionViewModel;
  pendingItemId: string | null;
  onRestore: (action: TodayRestoreAction) => void;
}) {
  return (
    <Card style={styles.skippedCard}>
      <View style={styles.sectionHeader}>
        <Text style={styles.cardTitle}>{section.title}</Text>
        <Text style={styles.cardHelper}>{section.countLabel}</Text>
      </View>
      {section.items.map((item, index) => (
        <ListRow
          first={index === 0}
          key={item.itemId}
          subtitle={`${item.placeTypeLabel} · ${item.address}`}
          title={`${item.orderLabel}. ${item.placeName}`}
          trailing={
            <SecondaryButton
              disabled={pendingItemId !== null}
              label={pendingItemId === item.itemId ? '처리 중...' : '되돌리기'}
              onPress={() => onRestore(item.restoreAction)}
              style={styles.rowButton}
            />
          }
        />
      ))}
    </Card>
  );
}

function UnavailableState({ viewModel }: { viewModel: TripTabUnavailableViewModel }) {
  return (
    <TripStateCard
      helper={viewModel.helper}
      primaryAction={{
        label: viewModel.primaryAction.label,
        onPress: () => router.push(viewModel.primaryAction.route),
      }}
      secondaryAction={{
        label: viewModel.secondaryAction.label,
        onPress: () => router.push(viewModel.secondaryAction.route),
      }}
      title={viewModel.title}
    />
  );
}

function TodayStatusLandingCard({ viewModel }: { viewModel: TripTodayStatusLandingViewModel }) {
  const isUpcoming = viewModel.tone === 'amber';

  return (
    <Card style={[styles.statusLandingCard, isUpcoming ? styles.upcomingCard : styles.pastCard]}>
      <Text style={[styles.statusLandingEyebrow, isUpcoming ? styles.upcomingText : styles.pastText]}>
        {viewModel.eyebrow}
      </Text>
      <Text style={[styles.statusLandingHero, isUpcoming ? styles.upcomingHero : styles.pastHero]}>
        {viewModel.heroLabel}
      </Text>
      <View style={styles.statusLandingCopy}>
        <Text style={styles.statusLandingTitle}>{viewModel.title}</Text>
        <Text style={styles.statusLandingHelper}>{viewModel.helper}</Text>
      </View>
      <PrimaryButton
        label={viewModel.primaryAction.label}
        onPress={() => router.push(viewModel.primaryAction.route)}
        style={isUpcoming ? styles.upcomingPrimaryButton : styles.pastPrimaryButton}
      />
      {viewModel.secondaryAction ? (
        <SecondaryButton
          label={viewModel.secondaryAction.label}
          onPress={() => router.push(viewModel.secondaryAction!.route)}
          style={styles.statusLandingSecondaryButton}
        />
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  directionsJumpLink: {
    alignSelf: 'center',
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: theme.space[3],
  },
  directionsJumpLinkText: {
    fontFamily: theme.font.family.semibold,
    fontSize: 14,
    color: theme.color.textMuted,
    textDecorationLine: 'underline',
  },
  // Mock 00: 18dp side gutters (TripScreen defaults to 16dp).
  v3Content: { paddingHorizontal: V3_SCREEN_PADDING },
  cardHelper: {
    color: theme.color.textMuted,
    fontFamily: theme.font.family.regular,
    fontSize: theme.font.size.body,
    lineHeight: theme.font.size.body * theme.font.leading.normal,
  },
  cardTitle: {
    color: theme.color.textStrong,
    fontFamily: theme.font.family.bold,
    fontSize: theme.font.size.subhead,
    fontWeight: theme.font.weight.bold,
  },
  errorTitle: {
    color: theme.color.danger,
    fontFamily: theme.font.family.bold,
    fontSize: theme.font.size.body,
    fontWeight: theme.font.weight.bold,
    textAlign: 'center',
  },
  failedExpenseActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: theme.space[2],
  },
  failedExpenseButton: {
    minHeight: theme.layout.tapMin,
    paddingHorizontal: theme.space[3],
  },
  failedExpenseCopy: {
    flex: 1,
    gap: theme.space[1],
    minWidth: 0,
  },
  failedExpenseItem: {
    borderTopColor: theme.color.borderSubtle,
    borderTopWidth: 1,
    gap: theme.space[3],
    paddingTop: theme.space[3],
  },
  failedExpenseItemFirst: {
    borderTopWidth: 0,
    paddingTop: 0,
  },
  eyebrow: {
    color: theme.color.primary,
    fontFamily: theme.font.family.bold,
    fontSize: theme.font.size.caption,
    fontWeight: theme.font.weight.bold,
  },
  flightAirport: {
    color: theme.color.textStrong,
    fontFamily: theme.font.family.bold,
    fontSize: theme.font.size.headline,
    fontWeight: theme.font.weight.bold,
  },
  flightConnector: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: theme.space[6],
  },
  flightConnectorText: {
    color: theme.color.textMuted,
    fontFamily: theme.font.family.bold,
    fontSize: theme.font.size.subhead,
    fontWeight: theme.font.weight.bold,
  },
  flightDate: {
    color: theme.color.textMuted,
    fontFamily: theme.font.family.regular,
    fontSize: theme.font.size.caption,
  },
  flightEndpoint: {
    backgroundColor: theme.color.surfaceSunken,
    borderColor: theme.color.borderSubtle,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    flex: 1,
    gap: theme.space[2],
    minWidth: 0,
    padding: theme.space[4],
  },
  flightEndpointRole: {
    color: theme.color.primary,
    fontFamily: theme.font.family.bold,
    fontSize: theme.font.size.micro,
    fontWeight: theme.font.weight.bold,
    letterSpacing: 0.5,
  },
  flightFeedback: {
    color: theme.color.danger,
    fontFamily: theme.font.family.regular,
    fontSize: theme.font.size.caption,
    lineHeight: theme.font.size.caption * theme.font.leading.normal,
    textAlign: 'center',
  },
  flightRoutePanel: {
    alignItems: 'stretch',
    flexDirection: 'row',
    gap: theme.space[3],
  },
  flightTime: {
    color: theme.color.textStrong,
    fontFamily: theme.font.family.bold,
    fontSize: theme.font.size.title,
    fontWeight: theme.font.weight.bold,
    letterSpacing: -0.3,
  },
  message: {
    color: theme.color.textBody,
    fontFamily: theme.font.family.regular,
    fontSize: theme.font.size.body,
    textAlign: 'center',
  },
  pastCard: {
    backgroundColor: theme.color.surfaceSunken,
    borderColor: theme.color.borderDefault,
  },
  pastHero: {
    color: theme.color.textMuted,
  },
  pastPrimaryButton: {
    backgroundColor: theme.color.ink[700],
  },
  pastText: {
    color: theme.color.textMuted,
  },
  quickExpenseSheetBody: {
    paddingBottom: theme.space[3],
  },
  quickExpenseSheetHeader: {
    gap: theme.space[1],
    marginBottom: theme.space[4],
  },
  quickExpenseStatusBox: {
    alignItems: 'center',
    gap: theme.space[3],
    paddingVertical: theme.space[4],
  },
  rowButton: {
    minHeight: theme.layout.tapMin,
    paddingHorizontal: theme.space[3],
    paddingVertical: theme.space[2],
  },
  sectionHeader: {
    gap: theme.space[1],
    paddingBottom: theme.space[2],
  },
  skippedCard: {
    gap: 0,
    paddingHorizontal: theme.space[5],
    paddingVertical: theme.space[4],
  },
  statusLandingCard: {
    gap: theme.space[4],
  },
  statusLandingCopy: {
    gap: theme.space[2],
  },
  statusLandingEyebrow: {
    fontFamily: theme.font.family.bold,
    fontSize: theme.font.size.micro,
    fontWeight: theme.font.weight.bold,
    letterSpacing: 1,
  },
  statusLandingHelper: {
    color: theme.color.textMuted,
    fontFamily: theme.font.family.regular,
    fontSize: theme.font.size.body,
    lineHeight: theme.font.size.body * theme.font.leading.normal,
  },
  statusLandingHero: {
    fontFamily: theme.font.family.bold,
    fontSize: theme.font.size.display,
    fontWeight: theme.font.weight.bold,
    letterSpacing: -0.8,
  },
  statusLandingSecondaryButton: {
    borderColor: theme.color.borderStrong,
  },
  statusLandingTitle: {
    color: theme.color.textStrong,
    fontFamily: theme.font.family.bold,
    fontSize: theme.font.size.headline,
    fontWeight: theme.font.weight.bold,
    lineHeight: theme.font.size.headline * theme.font.leading.snug,
  },
  upcomingCard: {
    backgroundColor: theme.color.accentSoft,
    borderColor: theme.color.amber[100],
  },
  upcomingHero: {
    color: theme.color.amber[700],
  },
  upcomingPrimaryButton: {
    backgroundColor: theme.color.amber[600],
  },
  upcomingText: {
    color: theme.color.amber[700],
  },
});
