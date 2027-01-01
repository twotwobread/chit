import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  ActivityIndicator,
  Animated,
  Easing,
  Keyboard,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { ClipboardList, Plus, Search, Wallet, X } from 'lucide-react-native';
import { SearchField } from '../../../../lib/design/patterns/search-field';

import type { ListTripExpensesResponse } from '@i-um/api-contract';

import { FilterChip, IconButton, theme } from '../../../../lib/design';
import { ledgerSettlementColors } from '../../../../lib/design/ledger-settlement-colors';
import { TripSpendReport } from '../../../../lib/trip-ui/TripSpendReport';
import { PlaceTypeIconTile } from '../../../../lib/trip-ui/PlaceTypeIcon';
import {
  IconTile,
  iconTileColor,
  V3_ICON_SIZE,
  V3_SCREEN_PADDING,
  V3_SECTION_GAP,
  V3Button,
  V3Card,
  V3CenterText,
  V3Label,
  V3ListRow,
  V3Num,
  V3SectionHeader,
  V3Title,
} from '../../../../lib/trip-ui/SecondaryScreenRows';
import { FullExpenseRecovery } from '../../../../lib/trip-ui/FullExpenseRecovery';
import { TripScreen, TripStateCard } from '../../../../lib/trip-ui/TripScreenScaffold';
import { listTripExpenses } from '../../../../lib/trips/expense-api';
import {
  buildExpenseCategoryBrowserViewModel,
  buildExpenseDashboardViewModel,
  buildExpenseDayBrowserViewModel,
  type ExpenseBrowserRowViewModel,
  type ExpenseCategoryBrowserViewModel,
  type ExpenseDashboardViewModel,
  type ExpenseDayBrowserViewModel,
  tripExpenseBucketId,
} from '../../../../lib/trips/expense-dashboard';
import {
  EXPENSE_SEARCH_QUERY_MAX_LENGTH,
  buildExpenseSearchEmptyState,
  buildExpenseSearchStatus,
  hasTripExpenseRows,
  normalizeTripExpenseSearchQuery,
} from '../../../../lib/trips/expense-search';
import { buildLedgerBreakdownRows, ledgerExcludedCountLabel, ledgerRowSubtitle } from '../../../../lib/trips/ledger-v3';
import {
  resolveTripExpensesRouteState,
  tripExpensesStatePath,
  type TripExpensesRouteMode,
  type TripExpensesRouteState,
} from '../../../../lib/trips/routes';
import { buildQuickExpenseRoute } from '../../../../lib/trips/quick-expense';
import { localDateString } from '../../../../lib/trips/status';
import { resolveTripShellDetail } from '../../../../lib/trips/trip-shell-detail';
import { useTripShellState } from '../../../../lib/trips/trip-shell-context';

const v3 = theme.color.v3;

type TripExpensesState =
  | { status: 'loading' }
  | { status: 'ready'; query: string; response: ListTripExpensesResponse }
  | { status: 'auth' }
  | { status: 'notFound' }
  | { status: 'error' };

type SearchProps = {
  query: string;
  activeQuery: string;
  hasResults: boolean;
  isSearching: boolean;
  onChange: (value: string) => void;
  onClear: () => void;
  onSubmit: () => void;
};

export default function TripExpensesTabScreen() {
  const {
    tripId: tripIdParam,
    mode: modeParam,
    dayId: dayIdParam,
    category: categoryParam,
  } = useLocalSearchParams<{
    tripId?: string | string[];
    mode?: string | string[];
    dayId?: string | string[];
    category?: string | string[];
  }>();
  const tripId = Array.isArray(tripIdParam) ? tripIdParam[0] : tripIdParam;
  const expenseRouteState = resolveTripExpensesRouteState({
    category: categoryParam,
    dayId: dayIdParam,
    mode: modeParam,
  });
  const shellState = useTripShellState();
  const [state, setState] = useState<TripExpensesState>({ status: 'loading' });
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearchQuery, setDebouncedSearchQuery] = useState('');
  const [isSearching, setIsSearching] = useState(false);
  const requestSeq = useRef(0);
  const stateStatusRef = useRef<TripExpensesState['status']>('loading');

  useEffect(() => {
    stateStatusRef.current = state.status;
  }, [state.status]);

  useEffect(() => {
    const timeout = setTimeout(() => {
      setDebouncedSearchQuery(normalizeTripExpenseSearchQuery(searchInput));
    }, 300);
    return () => clearTimeout(timeout);
  }, [searchInput]);

  const submitSearch = useCallback(() => {
    setDebouncedSearchQuery(normalizeTripExpenseSearchQuery(searchInput));
    Keyboard.dismiss();
  }, [searchInput]);

  const clearSearch = useCallback(() => {
    setSearchInput('');
    setDebouncedSearchQuery('');
    Keyboard.dismiss();
  }, []);

  const load = useCallback(async () => {
    if (!tripId) {
      setIsSearching(false);
      setState({ status: 'notFound' });
      return;
    }

    const shellDetail = resolveTripShellDetail(shellState, tripId);
    if (shellDetail.status === 'pending') {
      return;
    }
    if (shellDetail.status !== 'success') {
      setIsSearching(false);
      setState(expenseShellFailureState(shellDetail.status));
      return;
    }

    const requestID = requestSeq.current + 1;
    requestSeq.current = requestID;
    setIsSearching(stateStatusRef.current === 'ready');
    setState((current) => (current.status === 'ready' ? current : { status: 'loading' }));
    try {
      const response = await listTripExpenses(tripId, debouncedSearchQuery);
      if (requestSeq.current === requestID) {
        setState({ status: 'ready', query: debouncedSearchQuery, response });
        setIsSearching(false);
      }
    } catch {
      if (requestSeq.current === requestID) {
        setState({ status: 'error' });
        setIsSearching(false);
      }
    }
  }, [debouncedSearchQuery, shellState, tripId]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const updateExpenseRouteState = useCallback(
    (next: Partial<TripExpensesRouteState>) => {
      if (!tripId) {
        return;
      }
      router.replace(tripExpensesStatePath(tripId, { ...expenseRouteState, ...next }));
    },
    [expenseRouteState, tripId],
  );

  const shellDetail = tripId ? resolveTripShellDetail(shellState, tripId) : { status: 'notFound' as const };
  const detail = shellDetail.status === 'success' ? shellDetail.detail : null;
  const expenseEntryRoute =
    tripId && detail && !detail.trip.ledgerClosed ? buildExpenseEntryRoute(tripId, detail.days) : null;

  return (
    <View style={styles.root}>
      <TripScreen keyboardAware contentContainerStyle={styles.content}>
        {detail?.trip.ledgerClosed ? (
          <TripStateCard title="마감된 장부" helper="지출 내역을 확인할 수 있지만 변경할 수는 없어요." />
        ) : null}
        {tripId && state.status !== 'auth' && state.status !== 'notFound' ? (
          <FullExpenseRecovery key={tripId} tripId={tripId} returnTo="expenses" onSynced={load} />
        ) : null}
        {state.status === 'loading' ? <TripStateCard loading title="장부를 불러오는 중..." /> : null}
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
            helper="잠시 후 다시 시도해주세요."
            primaryAction={{ label: '다시 시도', onPress: () => void load() }}
            title="장부를 불러올 수 없어요."
          />
        ) : null}
        {state.status === 'ready' && detail ? (
          <>
            {expenseRouteState.mode === 'main' && !state.query && !searchInput && (
              <TripSpendReport tripId={tripId} key={tripId} days={detail.days} response={state.response} />
            )}
            <ExpenseContent
              mode={expenseRouteState.mode}
              onBack={() => updateExpenseRouteState({ mode: 'main', selectedCategory: null, selectedDayId: null })}
              onCategorySelect={(category) =>
                updateExpenseRouteState({ mode: 'categories', selectedCategory: category, selectedDayId: null })
              }
              onAddExpense={expenseEntryRoute ? () => router.push(expenseEntryRoute) : undefined}
              onDaySelect={(dayId) =>
                updateExpenseRouteState({ mode: 'days', selectedCategory: null, selectedDayId: dayId })
              }
              onOpenCategories={() => updateExpenseRouteState({ mode: 'categories', selectedDayId: null })}
              onOpenDays={() => updateExpenseRouteState({ mode: 'days', selectedCategory: null })}
              response={state.response}
              search={{
                activeQuery: debouncedSearchQuery,
                hasResults: hasTripExpenseRows(state.response),
                isSearching,
                onChange: setSearchInput,
                onClear: clearSearch,
                onSubmit: submitSearch,
                query: searchInput,
              }}
              selectedCategory={expenseRouteState.selectedCategory}
              selectedDayId={expenseRouteState.selectedDayId}
              tripDays={detail.days}
              tripId={tripId ?? ''}
            />
          </>
        ) : null}
      </TripScreen>
    </View>
  );
}

function ExpenseContent({
  mode,
  onAddExpense,
  onBack,
  onCategorySelect,
  onDaySelect,
  onOpenCategories,
  onOpenDays,
  response,
  search,
  selectedCategory,
  selectedDayId,
  tripDays,
  tripId,
}: {
  tripId: string;
  tripDays: Parameters<typeof buildExpenseDashboardViewModel>[0]['days'];
  response: ListTripExpensesResponse;
  mode: TripExpensesRouteMode;
  selectedDayId: string | null;
  selectedCategory: string | null;
  search: SearchProps;
  onAddExpense?: () => void;
  onOpenDays: () => void;
  onOpenCategories: () => void;
  onBack: () => void;
  onDaySelect: (dayId: string) => void;
  onCategorySelect: (category: string) => void;
}) {
  if (mode === 'days') {
    const viewModel = buildExpenseDayBrowserViewModel({
      tripId,
      days: tripDays,
      response,
      selectedSectionId: selectedDayId,
    });
    return <ExpenseDayBrowserContent onBack={onBack} onSelectDay={onDaySelect} search={search} viewModel={viewModel} />;
  }

  if (mode === 'categories') {
    const viewModel = buildExpenseCategoryBrowserViewModel({
      tripId,
      days: tripDays,
      response,
      selectedCategory: selectedCategory as Parameters<
        typeof buildExpenseCategoryBrowserViewModel
      >[0]['selectedCategory'],
    });
    return (
      <ExpenseCategoryBrowserContent
        onBack={onBack}
        onSelectCategory={onCategorySelect}
        search={search}
        viewModel={viewModel}
      />
    );
  }

  const viewModel = buildExpenseDashboardViewModel({ tripId, days: tripDays, response });
  if (viewModel.status === 'empty') {
    if (search.activeQuery || search.query || search.isSearching) return renderEmptySearch(search);
    return (
      <TripStateCard
        helper={viewModel.helper}
        primaryAction={onAddExpense ? { label: '지출 추가', onPress: onAddExpense } : undefined}
        title={viewModel.emptyTitle}
      />
    );
  }

  return (
    <>
      <ExpenseTotalCard onAddExpense={onAddExpense} viewModel={viewModel} />
      <ExpenseCategorySummaryCard onOpenCategories={onOpenCategories} viewModel={viewModel} />
      <ExpenseHistorySection
        key="history"
        emptyTitle="최근 장부 기록이 없어요."
        onOpenDays={onOpenDays}
        rows={viewModel.recentRows}
        search={search}
        title="지출 내역"
      />
    </>
  );
}

function ExpenseTotalCard({
  onAddExpense,
  viewModel,
}: {
  viewModel: Extract<ExpenseDashboardViewModel, { status: 'success' }>;
  onAddExpense?: () => void;
}) {
  const multiCurrency = viewModel.totalSections.length > 1;
  return (
    <>
      <Text accessibilityRole="header" style={styles.srHeading}>
        장부 합계
      </Text>
      {viewModel.totalSections.map((section) => (
        <View
          accessibilityLabel={`${section.currency} 여행에서 쓴 돈 ${section.totalAmountLabel}`}
          accessible
          key={section.currency}
          style={styles.totalHeading}
        >
          <V3Label>여행에서 쓴 돈 · {section.currency}</V3Label>
          <V3Title>
            <V3Num style={styles.heroAmount}>{section.totalAmountLabel}</V3Num>
          </V3Title>
        </View>
      ))}
      <V3Card style={styles.card}>
        {viewModel.totalSections.map((section) => (
          <V3ListRow
            caption={ledgerExcludedCountLabel(section)}
            icon={
              <IconTile tone="mint">
                <ClipboardList color={iconTileColor('mint')} size={V3_ICON_SIZE} strokeWidth={2} />
              </IconTile>
            }
            key={section.currency}
            label={multiCurrency ? `정산에 포함한 금액 · ${section.currency}` : '정산에 포함한 금액'}
            trailing={section.includedAmountLabel}
            trailingTone="strong"
          />
        ))}
        {onAddExpense ? (
          <V3Button
            accessibilityHint="선택한 여행의 지출 등록 방식을 선택합니다."
            icon={<Plus color={v3.button.onPrimary} size={19} strokeWidth={2.2} />}
            label="지출 추가"
            onPress={onAddExpense}
          />
        ) : null}
      </V3Card>
    </>
  );
}

function ExpenseCategorySummaryCard({
  onOpenCategories,
  viewModel,
}: {
  viewModel: Extract<ExpenseDashboardViewModel, { status: 'success' }>;
  onOpenCategories: () => void;
}) {
  const multiCurrency = viewModel.totalSections.length > 1;
  return (
    <>
      <V3SectionHeader
        action={{ label: '전체 보기 ›', accessibilityLabel: '지출 비중 전체 보기', onPress: onOpenCategories }}
        title="지출 비중"
      />
      <V3Card style={styles.card}>
        {viewModel.totalSections.map((section) => {
          const rows = buildLedgerBreakdownRows(section);
          return (
            <View key={section.currency}>
              <View
                accessibilityLabel={rows.map((row) => `${row.label} ${Math.round(row.ratio * 100)}%`).join(', ')}
                accessible
                style={styles.bar}
              >
                {rows.map((row) => (
                  <View key={row.key} style={[styles.barSegment, { flexGrow: Math.max(row.ratio, 0.01) }]} />
                ))}
              </View>
              {rows.map((row) => (
                <V3ListRow
                  caption={row.countLabel}
                  icon={
                    row.key === 'excluded' ? (
                      <IconTile tone="gold">
                        <Wallet color={iconTileColor('gold')} size={V3_ICON_SIZE} strokeWidth={2} />
                      </IconTile>
                    ) : (
                      <IconTile tone="mint">
                        <ClipboardList color={iconTileColor('mint')} size={V3_ICON_SIZE} strokeWidth={2} />
                      </IconTile>
                    )
                  }
                  key={row.key}
                  label={multiCurrency ? `${row.label} · ${section.currency}` : row.label}
                  trailing={row.amountLabel}
                  trailingTone="strong"
                />
              ))}
            </View>
          );
        })}
      </V3Card>
    </>
  );
}

/** `h2` 지출 내역 with a magnifier that expands into an inline search field; 취소 collapses and clears it. */
// Keep the same input mounted as the last match disappears or returns.
function renderEmptySearch(search: SearchProps) {
  const empty = buildExpenseSearchEmptyState(search.activeQuery);
  return (
    <ExpenseHistorySection
      key="history"
      emptyHelper={empty.helper}
      emptyTitle={empty.title}
      rows={[]}
      search={search}
      title="지출 내역"
    />
  );
}

function ExpenseHistorySection({
  emptyHelper,
  emptyTitle,
  onOpenDays,
  rows,
  search,
  title,
}: {
  title: string;
  emptyTitle: string;
  emptyHelper?: string;
  rows: ExpenseBrowserRowViewModel[];
  search: SearchProps;
  onOpenDays?: () => void;
}) {
  const { activeQuery, hasResults, isSearching, onChange, onClear, onSubmit, query } = search;
  const [searchOpen, setSearchOpen] = useState(false);
  const open = searchOpen || Boolean(query || activeQuery);
  const reduceMotion = useReduceMotion();
  const expand = useRef(new Animated.Value(open ? 1 : 0)).current;
  const status = buildExpenseSearchStatus({ hasResults, isSearching, query: activeQuery });

  useEffect(() => {
    if (reduceMotion) {
      expand.setValue(open ? 1 : 0);
      return;
    }
    const animation = Animated.timing(expand, {
      duration: 220,
      easing: Easing.out(Easing.cubic),
      toValue: open ? 1 : 0,
      useNativeDriver: false,
    });
    animation.start();
    return () => animation.stop();
  }, [expand, open, reduceMotion]);

  const closeSearch = () => {
    setSearchOpen(false);
    onClear();
  };

  return (
    <>
      <View style={[styles.historyHeader, open ? styles.historyHeaderOpen : null]}>
        {open ? (
          // Grows leftward from the magnifier's slot to the full header width; reduced motion snaps open.
          <Animated.View
            style={[
              styles.searchRow,
              {
                opacity: expand,
                width: expand.interpolate({ inputRange: [0, 1], outputRange: ['12%', '100%'] }),
              },
            ]}
          >
            <SearchField
              accessibilityHint="입력한 검색어로 장부 기록을 필터링합니다."
              accessibilityLabel="장부 검색어"
              autoFocus={searchOpen}
              maxLength={EXPENSE_SEARCH_QUERY_MAX_LENGTH}
              onChangeText={onChange}
              onSubmit={onSubmit}
              placeholder="지출 검색"
              submitLabel="장부 검색 실행"
              trailing={
                <>
                  {isSearching ? <ActivityIndicator color={theme.color.textLink} size="small" /> : null}
                  {query ? (
                    <IconButton accessibilityLabel="검색어 지우기" onPress={onClear} variant="plain">
                      <X color={v3.muted} size={17} strokeWidth={2.5} />
                    </IconButton>
                  ) : null}
                </>
              }
              value={query}
            />
            <Pressable
              accessibilityHint="검색어를 지우고 검색을 닫습니다."
              accessibilityLabel="장부 검색 닫기"
              accessibilityRole="button"
              hitSlop={8}
              onPress={closeSearch}
              style={styles.cancel}
            >
              <Text numberOfLines={1} style={styles.cancelText}>
                취소
              </Text>
            </Pressable>
          </Animated.View>
        ) : (
          <>
            <Text accessibilityRole="header" style={styles.sectionTitle}>
              {title}
            </Text>
            <Pressable
              accessibilityLabel="장부 검색 열기"
              accessibilityRole="button"
              hitSlop={12}
              onPress={() => setSearchOpen(true)}
              style={styles.searchIcon}
            >
              <Search color={v3.muted} size={19} strokeWidth={2} />
            </Pressable>
          </>
        )}
      </View>
      {status ? (
        <Text accessibilityLiveRegion="polite" style={styles.searchStatus}>
          {status.label}
        </Text>
      ) : null}
      <V3Card style={styles.card}>
        {rows.length === 0 ? (
          <V3CenterText>{emptyHelper ? `${emptyTitle} ${emptyHelper}` : emptyTitle}</V3CenterText>
        ) : (
          rows.map((row) => (
            <V3ListRow
              accessibilityHint="지출을 수정합니다."
              accessibilityLabel={row.accessibilityLabel}
              caption={ledgerRowSubtitle(row)}
              icon={<PlaceTypeIconTile type={row.category} />}
              key={row.id}
              label={row.title}
              onPress={() => router.push(row.editRoute)}
              trailing={row.amountLabel}
              trailingTone="strong"
            />
          ))
        )}
      </V3Card>
      {onOpenDays && rows.length > 0 ? (
        <Pressable accessibilityRole="button" hitSlop={8} onPress={onOpenDays} style={styles.secondaryLink}>
          <Text style={styles.secondaryLinkText}>일자별 보기 ›</Text>
        </Pressable>
      ) : null}
    </>
  );
}

function useReduceMotion(): boolean {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    let active = true;
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduce);
    void AccessibilityInfo.isReduceMotionEnabled()
      .then((value) => {
        if (active) setReduce(value);
      })
      .catch(() => undefined);
    return () => {
      active = false;
      sub.remove();
    };
  }, []);
  return reduce;
}

function ExpenseDayBrowserContent({
  onBack,
  onSelectDay,
  search,
  viewModel,
}: {
  viewModel: ExpenseDayBrowserViewModel;
  search: SearchProps;
  onBack: () => void;
  onSelectDay: (dayId: string) => void;
}) {
  if (viewModel.status === 'empty') {
    if (search.activeQuery || search.query || search.isSearching) return renderEmptySearch(search);
    return (
      <TripStateCard
        helper={viewModel.helper}
        primaryAction={{ label: '장부로 돌아가기', onPress: onBack }}
        title={viewModel.emptyTitle}
      />
    );
  }

  return (
    <>
      <SubscreenHeader onBack={onBack} title={viewModel.title} />
      <View style={styles.chipList}>
        {viewModel.sections.map((section) => (
          <FilterChip
            key={section.id}
            label={section.title}
            onPress={() => onSelectDay(section.id)}
            selected={section.id === viewModel.selectedSection.id}
            statusLabel={section.dateLabel ?? (section.id === tripExpenseBucketId ? '기타' : undefined)}
          />
        ))}
      </View>
      <ExpenseHistorySection
        key="history"
        emptyTitle="이 구간에 장부 기록이 없어요."
        rows={viewModel.selectedSection.rows}
        search={search}
        title={viewModel.selectedSection.title}
      />
    </>
  );
}

function ExpenseCategoryBrowserContent({
  onBack,
  onSelectCategory,
  search,
  viewModel,
}: {
  viewModel: ExpenseCategoryBrowserViewModel;
  search: SearchProps;
  onBack: () => void;
  onSelectCategory: (category: string) => void;
}) {
  if (viewModel.status === 'empty') {
    if (search.activeQuery || search.query || search.isSearching) return renderEmptySearch(search);
    return (
      <TripStateCard
        helper={viewModel.helper}
        primaryAction={{ label: '장부로 돌아가기', onPress: onBack }}
        title={viewModel.emptyTitle}
      />
    );
  }

  return (
    <>
      <SubscreenHeader onBack={onBack} title={viewModel.title} />
      <View style={styles.chipList}>
        {viewModel.categoryChips.map((chip) => (
          <FilterChip
            key={chip.category}
            label={chip.label}
            onPress={() => onSelectCategory(chip.category)}
            selected={chip.selected}
          />
        ))}
      </View>
      <V3Card style={styles.card}>
        {viewModel.selectedCategorySummaries.map((summary) => (
          <V3ListRow
            key={summary.currency}
            caption={`${summary.currency} · ${summary.expenseCountLabel} · ${summary.percentageLabel}`}
            label={summary.label}
            trailing={summary.amountLabel}
            trailingTone="strong"
          />
        ))}
      </V3Card>
      <ExpenseHistorySection
        key="history"
        emptyTitle="이 카테고리에 장부 기록이 없어요."
        rows={viewModel.rows}
        search={search}
        title="장부 기록"
      />
    </>
  );
}

function SubscreenHeader({ onBack, title }: { title: string; onBack: () => void }) {
  return (
    <View style={styles.subscreenHeader}>
      <V3Button label="장부로 돌아가기" onPress={onBack} tone="plain" />
      <V3Title>{title}</V3Title>
    </View>
  );
}

function buildExpenseEntryRoute(tripId: string, days: Parameters<typeof buildExpenseDashboardViewModel>[0]['days']) {
  const orderedDays = [...days].sort((left, right) => left.dayOrder - right.dayOrder);
  const today = localDateString();
  const entryDay = orderedDays.find((day) => day.date === today) ?? orderedDays[0] ?? null;
  return entryDay ? buildQuickExpenseRoute(tripId, entryDay.id, null, 'expenses') : null;
}

function expenseShellFailureState(status: 'auth' | 'notFound' | 'error'): TripExpensesState {
  if (status === 'error') {
    return { status: 'error' };
  }
  return { status };
}

const styles = StyleSheet.create({
  root: {
    backgroundColor: v3.canvas,
    flex: 1,
  },
  bar: {
    borderRadius: 8,
    flexDirection: 'row',
    gap: 2,
    height: 10,
    marginBottom: 4,
    marginTop: 12,
    overflow: 'hidden',
  },
  barSegment: {
    backgroundColor: ledgerSettlementColors.bar,
  },
  cancel: {
    justifyContent: 'center',
    minHeight: theme.layout.tapMin,
    paddingHorizontal: 4,
  },
  cancelText: {
    color: v3.muted,
    fontFamily: theme.font.family.regular,
    fontSize: 14,
  },
  card: {
    marginVertical: 12,
  },
  chipList: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: theme.space[3],
    marginTop: 12,
  },
  content: {
    alignItems: 'stretch',
    gap: 0,
    paddingHorizontal: V3_SCREEN_PADDING,
    paddingTop: V3_SCREEN_PADDING,
  },
  totalHeading: { gap: V3_SECTION_GAP },
  heroAmount: {
    color: v3.ink,
    fontFamily: theme.font.family.bold,
    fontSize: 27,
  },
  historyHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginHorizontal: 2,
    marginTop: 10,
    minHeight: 24,
  },
  historyHeaderOpen: {
    justifyContent: 'flex-end',
  },
  searchIcon: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 8,
  },
  searchStatus: {
    color: v3.muted,
    fontFamily: theme.font.family.regular,
    fontSize: 13,
    marginHorizontal: 2,
    marginTop: 6,
  },
  secondaryLink: {
    alignSelf: 'center',
    justifyContent: 'center',
    minHeight: theme.layout.tapMin,
  },
  secondaryLinkText: {
    color: v3.muted,
    fontFamily: theme.font.family.regular,
    fontSize: 14,
  },
  sectionTitle: {
    color: v3.ink,
    fontFamily: theme.font.family.display,
    fontSize: 19,
    lineHeight: 24,
  },
  srHeading: {
    height: 1,
    opacity: 0,
    position: 'absolute',
    width: 1,
  },
  subscreenHeader: {
    gap: theme.space[4],
    marginTop: 12,
  },
});
