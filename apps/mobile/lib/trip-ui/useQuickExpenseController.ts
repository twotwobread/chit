import { type PaymentDraft, parsePayments, restorePayments } from '../trips/expense-payments';
import { packCalculation, unpackCalculation, type Calculation } from '../trips/calculation';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { receiptInbox } from '../trips/receipt-inbox';
import { loadQuickExpensePreset, saveQuickExpensePreset } from '../trips/quick-expense-preset';
import { usesTripExpenseEndpoint } from '../trips/expense-place';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';

import {
  type ExpenseCategory,
  type PaymentMethod,
  type ExpenseReceiptDraft,
  type ScheduleItem,
  type SupportedCurrency,
} from '@i-um/api-contract';

import { apiErrorStatus, clearStoredSessionOnAuthError, isApiStatus } from '../auth/errors';
import { cancelExpenseReceiptDraft, createManualTripPlace } from '../trips/expense-api';
import { getTripDayItinerary, listTripScheduleItems } from '../trips/itinerary-api';
import { listTripParticipants } from '../trips/trip-api';
import { getScheduleItems } from '../trips/day-itinerary';
import { resolveTripShellDetail } from '../trips/trip-shell-detail';
import { useTripShellState } from '../trips/trip-shell-context';
import { buildTripItinerariesFromTripScheduleItems } from '../trips/trip-map';
import {
  buildCreateQuickExpenseRequest,
  buildCreateTripExpenseRequest,
  buildDefaultSplitParticipantIds,
  buildQuickExpenseManualSplitInputsFromRows,
  buildQuickExpenseViewModel,
  buildSavedEqualSplitSummary,
  formatAmountInput,
  quickExpenseFailureMessage,
  resolveQuickExpenseFormMode,
  resolveQuickExpenseItemDayId,
  resolveTodayQuickExpenseInitialItemId,
  resolveQuickExpenseReturnPath,
  toggleQuickExpenseSplitParticipant,
  type QuickExpenseFormErrors,
  type QuickExpenseManualSplitInput,
  type QuickExpenseSavedSplitSummary,
  type QuickExpenseSplitPolicy,
  type QuickExpenseViewModel,
} from '../trips/quick-expense';
import { getStoredAuthUser } from '../auth/client';
import { offlineQuickExpenseStore as store } from '../trips/offline-quick-expense-async-storage';
import {
  newOfflineQuickExpenseClientMutationId,
  type FullExpenseDraft,
  type FullExpenseDraftScope,
  type FullExpenseContext,
} from '../trips/offline-quick-expense-store';
import { syncFullExpenses } from '../trips/sync-full-expense';
import { localDateString } from '../trips/status';

export type QuickExpenseState =
  | { status: 'loading' }
  | FullExpenseContext
  | { status: 'auth' }
  | { status: 'invalid' }
  | { status: 'notFound'; message: string }
  | { status: 'error'; message: string };

export function useQuickExpenseController() {
  const {
    tripId: tripIdParam,
    date: dateParam,
    itemId: itemIdParam,
    returnTo: returnToParam,
    returnDayId: returnDayIdParam,
    recoveryId,
  } = useLocalSearchParams<{
    recoveryId?: string;
    tripId?: string | string[];
    date?: string | string[];
    itemId?: string | string[];
    returnTo?: string | string[];
    returnDayId?: string | string[];
  }>();
  const tripId = Array.isArray(tripIdParam) ? tripIdParam[0] : tripIdParam;
  const date = Array.isArray(dateParam) ? dateParam[0] : dateParam;
  const routeItemId = Array.isArray(itemIdParam) ? itemIdParam[0] : itemIdParam;
  const returnTo = Array.isArray(returnToParam) ? returnToParam[0] : returnToParam;
  const routeReturnDayId = Array.isArray(returnDayIdParam) ? returnDayIdParam[0] : returnDayIdParam;
  const shellState = useTripShellState();

  const [state, setState] = useState<QuickExpenseState>({ status: 'loading' });
  const [titleInput, setTitleInput] = useState('');
  const [expenseDateInput, setExpenseDateInput] = useState(localDateString());
  const [calculation, setCalculation] = useState<Calculation>();
  const [amountInput, setAmountInput] = useState('');
  const [memoInput, setMemoInput] = useState('');
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [selectedTripDayId, setSelectedTripDayId] = useState<string | null>(null);
  const [payerParticipantId, setPayerParticipantId] = useState<string | null>(null);
  const [selectedSplitParticipantIds, setSelectedSplitParticipantIds] = useState<string[]>([]);
  const [splitPolicy, setSplitPolicy] = useState<QuickExpenseSplitPolicy>('equal');
  const [manualSplitInputs, setManualSplitInputs] = useState<QuickExpenseManualSplitInput[]>([]);
  const [includeInSettlement, setIncludeInSettlement] = useState(true);
  const [paymentRows, setPaymentRows] = useState<PaymentDraft[]>([]);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>();
  const [expenseCategory, setExpenseCategory] = useState<ExpenseCategory>('etc');
  const [errors, setErrors] = useState<QuickExpenseFormErrors>({});
  const [saving, setSaving] = useState(false);
  const [formMessage, setFormMessage] = useState<string | null>(null);
  const [savedSummary, setSavedSummary] = useState<QuickExpenseSavedSplitSummary | null>(null);
  const [receiptDraft, setReceiptDraft] = useState<ExpenseReceiptDraft | null>(null);
  const [selectedTripPlaceId, setSelectedTripPlaceId] = useState<string | null>(null);
  const [receiptBusy, setReceiptBusy] = useState(false);
  const [receiptPlaceBusy, setReceiptPlaceBusy] = useState(false);
  const [receiptMessage, setReceiptMessage] = useState<string | null>(null);

  const [scope, setScope] = useState<FullExpenseDraftScope | null>(null);
  const mutationId = useRef('');
  const recoveryVersion = useRef<string | undefined>(undefined);
  const originalFields = useRef<Pick<FullExpenseDraft, 'expenseKind' | 'originalReceiptId'>>({});
  const loadVersion = useRef(0);
  const submitted = useRef(false);
  const submitting = useRef(false);
  const [localStatus, setLocalStatus] = useState<string | null>(null);
  const fullDraft = useMemo<FullExpenseDraft | null>(
    () =>
      state.status === 'success'
        ? {
            ...originalFields.current,
            context: state,
            mutationId: mutationId.current,
            titleInput,
            expenseDateInput,
            amountInput,
            memoInput,
            calculation,
            selectedItemId,
            selectedTripDayId,
            payerParticipantId,
            selectedSplitParticipantIds,
            splitPolicy,
            manualSplitInputs,
            includeInSettlement,
            paymentRows,
            paymentMethod,
            expenseCategory,
            selectedTripPlaceId,
            receiptDraft,
          }
        : null,
    [
      state,
      titleInput,
      expenseDateInput,
      amountInput,
      memoInput,
      calculation,
      selectedItemId,
      selectedTripDayId,
      payerParticipantId,
      selectedSplitParticipantIds,
      splitPolicy,
      manualSplitInputs,
      includeInSettlement,
      paymentRows,
      paymentMethod,
      expenseCategory,
      selectedTripPlaceId,
      receiptDraft,
    ],
  );

  useEffect(() => {
    if (scope && fullDraft && !submitted.current) {
      void store
        .saveFullDraft(scope, fullDraft)
        .then(async () => {
          if (fullDraft.receiptDraft) {
            await receiptInbox(AsyncStorage, scope.ownerUserId, scope.tripId)
              .remove(fullDraft.receiptDraft.id)
              .catch(() => setReceiptMessage('영수증 보관함을 정리하지 못했어요. 중복 여부를 확인해 주세요.'));
          }
        })
        .catch(() => setFormMessage('임시 저장에 실패했어요. 기기 저장 공간을 확인해주세요.'));
    }
  }, [scope, fullDraft]);

  const restore = (draft: FullExpenseDraft) => {
    originalFields.current = { expenseKind: draft.expenseKind, originalReceiptId: draft.originalReceiptId };
    mutationId.current = draft.mutationId;
    setTitleInput(draft.titleInput);
    setExpenseDateInput(draft.expenseDateInput);
    setAmountInput(draft.amountInput);
    setMemoInput(draft.memoInput);
    setCalculation(draft.calculation);
    setSelectedItemId(draft.selectedItemId);
    setSelectedTripDayId(draft.selectedTripDayId);
    setPayerParticipantId(draft.payerParticipantId);
    setSelectedSplitParticipantIds(draft.selectedSplitParticipantIds);
    setSplitPolicy(draft.splitPolicy);
    setManualSplitInputs(draft.manualSplitInputs);
    setIncludeInSettlement(draft.includeInSettlement);
    setPaymentMethod(draft.paymentMethod);
    setPaymentRows(draft.paymentRows ?? []);
    setExpenseCategory(draft.expenseCategory);
    setSelectedTripPlaceId(draft.selectedTripPlaceId);
    setReceiptDraft(draft.receiptDraft);
    setState(draft.context);
  };

  const handleAuthError = useCallback(async (error: unknown) => {
    if (!(await clearStoredSessionOnAuthError(error))) {
      return false;
    }

    setState({ status: 'auth' });
    return true;
  }, []);

  const load = useCallback(async () => {
    if (!tripId || !date) {
      setState({ status: 'invalid' });
      return;
    }

    const version = ++loadVersion.current;
    setScope(null);
    setState({ status: 'loading' });
    setSaving(false);
    setErrors({});
    setFormMessage(null);
    setSavedSummary(null);
    setReceiptDraft(null);
    setSelectedTripPlaceId(null);
    setReceiptBusy(false);
    setReceiptPlaceBusy(false);
    setReceiptMessage(null);

    let restored = false;
    const shellDetail = resolveTripShellDetail(shellState, tripId);
    try {
      const user = await getStoredAuthUser();
      if (version !== loadVersion.current) return;
      if (shellDetail.status === 'auth' || shellDetail.status === 'notFound') {
        setState(quickExpenseShellFailureState(shellDetail.status));
        return;
      }
      const nextScope = {
        ownerUserId: user.id,
        tripId,
        tripDayId: date,
        route: returnTo ?? 'day',
        itemId: routeItemId,
        recoveryId,
        returnDayId: routeReturnDayId,
      };
      const cached = await store.loadFullDraft(nextScope);
      const queue = await store.listQueue(tripId, user.id);
      if (version !== loadVersion.current) return;
      const recovery = recoveryId
        ? queue.find((item) => item.id === recoveryId && item.status === 'failed' && !item.deliveryUncertain)
        : null;
      if (recoveryId && !recovery) {
        setState({ status: 'error', message: '목록에서 현재 저장 상태를 다시 확인해주세요.' });
        return;
      }
      recoveryVersion.current = recovery?.updatedAt;
      originalFields.current = {};
      setLocalStatus(null);
      submitted.current = false;
      const draft = cached ?? recovery?.fullEntry?.draft;
      if (draft && (!queue.some((item) => item.id === draft.mutationId) || recovery)) {
        setScope(nextScope);
        restore(draft);
        restored = true;
        if (shellDetail.status !== 'success') return;
      }
      if (shellDetail.status === 'pending') return;
      if (shellDetail.status !== 'success') {
        setState(quickExpenseShellFailureState(shellDetail.status));
        return;
      }
      const participantsResponse = await listTripParticipants(tripId);
      const tripDetail = shellDetail.detail;
      const formMode = recovery && recovery.endpoint !== 'trip' ? 'today' : resolveQuickExpenseFormMode(returnTo);
      const usesTripExpenseMode = formMode === 'settlement';
      const itineraries = usesTripExpenseMode
        ? buildTripItinerariesFromTripScheduleItems(tripDetail.days, await listTripScheduleItems(tripId))
        : [await getTripDayItinerary(tripId, date)];
      const itinerary = itineraries.find((candidate) => candidate.day.id === date) ?? itineraries[0];
      if (version !== loadVersion.current) return;
      if (!itinerary) {
        setState({ status: 'invalid' });
        return;
      }
      if (restored) {
        setState((current) =>
          current.status === 'success'
            ? {
                ...current,
                itinerary,
                itineraries,
                participants: participantsResponse.participants,
              }
            : current,
        );
        return;
      }
      setScope(nextScope);
      const scheduleItems = itineraries.flatMap((candidate) => getScheduleItems(candidate));
      const selectedItemId = usesTripExpenseMode
        ? routeItemId && scheduleItems.some((item) => item.id === routeItemId)
          ? routeItemId
          : null
        : resolveTodayQuickExpenseInitialItemId(scheduleItems, routeItemId);
      const initialTripDayId = usesTripExpenseMode
        ? resolveQuickExpenseItemDayId(itineraries, selectedItemId)
        : (resolveQuickExpenseItemDayId(itineraries, selectedItemId) ?? itinerary.day.id);
      const participants = participantsResponse.participants;
      const context: FullExpenseContext = {
        status: 'success',
        tripName: tripDetail.trip.name,
        currency: tripDetail.trip.defaultCurrency,
        itinerary,
        itineraries,
        mode: formMode,
        participants,
        shouldChooseItem: !usesTripExpenseMode && selectedItemId === null,
      };
      if (recovery) {
        const request = recovery.request;
        const currency = request.currency ?? context.currency;
        restore({
          context: { ...context, currency },
          mutationId: recovery.id,
          paymentMethod: request.paymentMethod,
          paymentRows: restorePayments(request.payments, currency),
          expenseKind: request.expenseKind,
          originalReceiptId: request.receiptDraftId,
          receiptDraft: null,
          titleInput: request.title ?? '',
          expenseDateInput: request.expenseDate ?? localDateString(),
          amountInput: formatAmountInput(request.amountMinor, currency),
          calculation: unpackCalculation(request.calculation, request),
          memoInput: request.memo ?? '',
          selectedItemId: request.scheduleItemId,
          selectedTripDayId: recovery.tripDayId,
          selectedTripPlaceId: request.tripPlaceId,
          payerParticipantId: request.payerParticipantId,
          splitPolicy: request.splitPolicy as QuickExpenseSplitPolicy,
          selectedSplitParticipantIds: request.participantIds ?? request.splits?.map((row) => row.participantId) ?? [],
          manualSplitInputs:
            request.splits?.map((row) => ({
              participantId: row.participantId,
              amountInput: formatAmountInput(row.amountMinor, currency),
            })) ?? [],
          includeInSettlement: request.includeInSettlement ?? request.expenseKind !== 'public_fund',
          expenseCategory: request.expenseCategory ?? 'etc',
        });
      } else {
        const preset = await loadQuickExpensePreset({ ownerUserId: user.id, tripId, participants }).catch(() => null);
        if (version !== loadVersion.current) return;
        restore({
          paymentMethod: preset?.paymentMethod,
          context,
          mutationId: newOfflineQuickExpenseClientMutationId(),
          titleInput: '',
          expenseDateInput: usesTripExpenseMode ? localDateString() : itinerary.day.date,
          amountInput: '',
          memoInput: '',
          selectedItemId,
          selectedTripDayId: initialTripDayId,
          payerParticipantId: participants.length === 1 ? participants[0].participantId : null,
          selectedSplitParticipantIds: buildDefaultSplitParticipantIds(participants),
          splitPolicy: 'equal',
          manualSplitInputs: [],
          includeInSettlement: true,
          expenseCategory: expenseCategoryFromScheduleItems(scheduleItems, selectedItemId),
          selectedTripPlaceId: null,
          receiptDraft: null,
        });
      }
    } catch (error) {
      if (version !== loadVersion.current) return;
      if (await handleAuthError(error)) {
        return;
      }
      if (isApiStatus(error, 403, 404)) {
        setState({ status: 'notFound', message: quickExpenseFailureMessage(apiErrorStatus(error)) });
        return;
      }
      if (restored) return;
      setState({
        status: 'error',
        message: quickExpenseFailureMessage(apiErrorStatus(error)),
      });
    }
  }, [date, handleAuthError, recoveryId, returnTo, routeItemId, routeReturnDayId, shellState, tripId]);

  useFocusEffect(
    useCallback(() => {
      void load();
      return () => {
        loadVersion.current++;
      };
    }, [load]),
  );

  const updateTitleInput = (value: string) => {
    setTitleInput(value);
    setErrors((current) => ({ ...current, title: undefined }));
    setFormMessage(null);
  };

  const updateExpenseDateInput = (value: string) => {
    setExpenseDateInput(value);
    setErrors((current) => ({ ...current, expenseDate: undefined }));
    setFormMessage(null);
  };

  const updateAmountInput = (value: string) => {
    setCalculation(undefined);
    setAmountInput(value);
    setErrors((current) => ({ ...current, amount: undefined }));
    setFormMessage(null);
  };

  const selectCurrency = (currency: SupportedCurrency) => {
    setCalculation(undefined);
    setState((current) => (current.status === 'success' ? { ...current, currency } : current));
    setErrors((current) => ({ ...current, amount: undefined }));
    setFormMessage(null);
  };

  const selectExpenseCategory = (nextExpenseCategory: ExpenseCategory) => {
    setExpenseCategory(nextExpenseCategory);
    setFormMessage(null);
  };

  const selectItem = (itemId: string) => {
    setSelectedItemId(itemId);
    setSelectedTripPlaceId(null);
    if (state.status === 'success') {
      setSelectedTripDayId(resolveQuickExpenseItemDayId(state.itineraries, itemId) ?? selectedTripDayId);
      setExpenseCategory(
        expenseCategoryFromScheduleItems(
          state.itineraries.flatMap((candidate) => getScheduleItems(candidate)),
          itemId,
        ),
      );
    }
    setErrors((current) => ({ ...current, item: undefined }));
    setFormMessage(null);
  };

  const selectTripDay = (tripDayId: string) => {
    setSelectedTripDayId(tripDayId);
    setSelectedItemId(null);
    setErrors((current) => ({ ...current, item: undefined }));
    setFormMessage(null);
  };

  const clearTripDay = () => {
    setSelectedTripDayId(null);
    setSelectedItemId(null);
    setErrors((current) => ({ ...current, item: undefined }));
    setFormMessage(null);
  };

  const selectPayer = (participantId: string) => {
    setPayerParticipantId(participantId);
    setPaymentRows((rows) => rows.map((r, i) => (i === 0 ? { ...r, participantId, walletSource: undefined } : r)));
    setErrors((current) => ({ ...current, payer: undefined }));
    setFormMessage(null);
  };

  const toggleSplitParticipant = (participantId: string) => {
    setSelectedSplitParticipantIds((current) => toggleQuickExpenseSplitParticipant(current, participantId));
    setErrors((current) => ({ ...current, participants: undefined }));
    setFormMessage(null);
  };

  const selectSplitPolicy = (
    policy: QuickExpenseSplitPolicy,
    previewRows: QuickExpenseViewModel['splitPreviewRows'],
  ) => {
    setSplitPolicy(policy);
    if (policy === 'manual' && manualSplitInputs.length === 0) {
      const currency = state.status === 'success' ? state.currency : 'KRW';
      setManualSplitInputs(buildQuickExpenseManualSplitInputsFromRows(previewRows, currency));
    }
    setErrors((current) => ({ ...current, participants: undefined }));
    setFormMessage(null);
  };

  const toggleIncludeInSettlement = () => {
    setIncludeInSettlement((current) => !current);
    setFormMessage(null);
  };

  const updateManualSplitInput = (participantId: string, amount: string) => {
    setManualSplitInputs((current) => {
      const index = current.findIndex((split) => split.participantId === participantId);
      if (index < 0) {
        return [...current, { participantId, amountInput: amount }];
      }
      return current.map((split) =>
        split.participantId === participantId ? { ...split, amountInput: amount } : split,
      );
    });
    setErrors((current) => ({ ...current, participants: undefined }));
    setFormMessage(null);
  };

  const acceptReceiptDraft = (draft: ExpenseReceiptDraft) => {
    if (state.status !== 'success' || !tripId) {
      return;
    }
    const previousDraft = receiptDraft;
    if (previousDraft) {
      void cancelExpenseReceiptDraft(tripId, previousDraft.id).catch(() => undefined);
    }
    originalFields.current.originalReceiptId = null;
    setReceiptDraft(draft);
    setReceiptMessage(null);
    setFormMessage(null);
    applyReceiptDraft(draft, state);
  };

  const clearReceiptDraft = async () => {
    if (!tripId || !receiptDraft || receiptBusy) {
      return;
    }
    const draft = receiptDraft;
    setReceiptDraft(null);
    setReceiptMessage(null);
    setReceiptBusy(true);
    try {
      await cancelExpenseReceiptDraft(tripId, draft.id);
    } catch (error) {
      if (await handleAuthError(error)) {
        return;
      }
      setReceiptMessage('영수증 초안을 해제했지만 정리에 실패했어요. 잠시 후 다시 시도해주세요.');
    } finally {
      setReceiptBusy(false);
    }
  };

  const applyReceiptDraft = (
    draft: ExpenseReceiptDraft,
    currentState: Extract<QuickExpenseState, { status: 'success' }>,
  ) => {
    const extraction = draft.extraction;
    const candidateCurrency = extraction.currency ?? currentState.currency;
    const warnings: string[] = [];
    if (extraction.currency && extraction.currency !== currentState.currency) {
      selectCurrency(extraction.currency);
    }
    if (extraction.totalAmountMinor != null) {
      setAmountInput(formatAmountInput(extraction.totalAmountMinor, candidateCurrency));
      setErrors((current) => ({ ...current, amount: undefined }));
    }
    if (currentState.mode === 'settlement') {
      const titleCandidate = extraction.expenseTitle?.trim() || extraction.merchantName?.trim() || '';
      if (titleCandidate) {
        setTitleInput(titleCandidate);
        setErrors((current) => ({ ...current, title: undefined }));
      }
      if (extraction.expenseDate) {
        setExpenseDateInput(extraction.expenseDate);
        setErrors((current) => ({ ...current, expenseDate: undefined }));
      }
    }
    const providerWarning = extraction.warnings[0];
    setReceiptMessage(
      [
        `영수증 초안을 채웠어요. 신뢰도 ${receiptConfidenceLabel(extraction.confidence)} · 저장 전 금액/결제자/분할을 확인해주세요.`,
        providerWarning,
        ...warnings,
      ]
        .filter(Boolean)
        .join('\n'),
    );
  };

  const createReceiptPlaceCandidate = async () => {
    if (!tripId || !receiptDraft || receiptPlaceBusy) {
      return;
    }
    const name =
      receiptDraft.extraction.placeCandidateName?.trim() || receiptDraft.extraction.merchantName?.trim() || '';
    const address =
      receiptDraft.extraction.placeCandidateAddress?.trim() || receiptDraft.extraction.merchantAddress?.trim() || '';
    if (!name || !address) {
      setReceiptMessage('등록할 장소 후보의 이름과 주소를 확인해주세요.');
      return;
    }
    setReceiptPlaceBusy(true);
    setReceiptMessage(null);
    try {
      const response = await createManualTripPlace(tripId, { name, address, placeType: 'food' });
      setSelectedTripPlaceId(response.place.id);
      setSelectedItemId(null);
      setExpenseCategory('food');
      setErrors((current) => ({ ...current, item: undefined }));
      setReceiptMessage(
        `${response.place.name}을 여행 장소로 등록했어요. 일정에는 추가하지 않고 이 지출에만 연결해요.`,
      );
    } catch (error) {
      if (await handleAuthError(error)) {
        return;
      }
      setReceiptMessage('장소를 등록할 수 없어요. 이름과 주소를 확인한 뒤 다시 시도해주세요.');
    } finally {
      setReceiptPlaceBusy(false);
    }
  };

  const submit = async () => {
    if (state.status !== 'success' || !scope || !fullDraft || submitting.current || submitted.current) return;
    const common = {
      amountInput,
      currency: state.currency,
      paymentMethod: paymentRows.length ? undefined : paymentMethod,
      expenseCategory,
      scheduleItemId: selectedItemId,
      tripPlaceId: selectedTripPlaceId,
      splitPolicy,
      participantIds: selectedSplitParticipantIds,
      manualSplitInputs: manualSplitInputs.filter((row) => selectedSplitParticipantIds.includes(row.participantId)),
      payerParticipantId,
      memoInput,
      includeInSettlement,
      receiptDraftId: receiptDraft?.id ?? originalFields.current.originalReceiptId ?? null,
    };
    const isTrip = usesTripExpenseEndpoint(state.mode, selectedItemId, selectedTripPlaceId);
    const validation = isTrip
      ? buildCreateTripExpenseRequest({ ...common, titleInput, expenseDate: expenseDateInput, selectedTripDayId })
      : buildCreateQuickExpenseRequest({ ...common, clientMutationId: fullDraft.mutationId });
    if (!validation.ok) {
      setErrors(validation.errors);
      return;
    }
    let payments;
    try {
      payments = parsePayments(paymentRows, state.currency, validation.request.amountMinor);
      if (payments && fullDraft.expenseKind === 'public_fund') throw new Error('fund');
    } catch {
      setFormMessage('개인 결제분의 합계가 지출 금액과 일치하는지 확인해 주세요.');
      return;
    }
    let savedCalculation;
    try {
      savedCalculation = packCalculation(calculation, validation.request);
    } catch {
      setFormMessage('품목이 너무 많아요. 지출을 나눠서 등록해 주세요.');
      return;
    }
    submitting.current = true;
    setSaving(true);
    setFormMessage(null);
    try {
      if ((await getStoredAuthUser())?.id !== scope.ownerUserId) {
        setState({ status: 'auth' });
        return;
      }
      await store.enqueue({
        id: fullDraft.mutationId,
        ownerUserId: scope.ownerUserId,
        tripId: scope.tripId,
        tripDayId: selectedTripDayId ?? scope.tripDayId,
        endpoint: isTrip ? 'trip' : 'day',
        expectedFailedVersion: recoveryVersion.current,
        request: {
          ...validation.request,
          ...(payments && { payments, requestId: fullDraft.mutationId }),
          ...(savedCalculation && { calculation: savedCalculation }),
          ...(fullDraft.expenseKind && { expenseKind: fullDraft.expenseKind }),
        },
        fullEntry: { scope, draft: fullDraft },
      });
      submitted.current = true;
      await saveQuickExpensePreset({
        ownerUserId: scope.ownerUserId,
        tripId: scope.tripId,
        preset: {
          expenseKind: fullDraft.expenseKind ?? 'regular',
          paymentMethod,
          includeInSettlement,
          payerParticipantId: validation.request.payerParticipantId,
          splitParticipantIds: selectedSplitParticipantIds,
          splitTargetMode:
            state.participants.length <= 1
              ? 'self'
              : selectedSplitParticipantIds.length === state.participants.length
                ? 'all'
                : 'custom',
        },
      }).catch(() => undefined);
      setLocalStatus('기기에 저장했어요. 연결되면 장부에 반영돼요.');
      await store.clearFullDraft(scope, fullDraft.mutationId);
      const result = await syncFullExpenses(scope.tripId, scope.ownerUserId, fullDraft.mutationId, ({ expense }) => {
        setSavedSummary(buildSavedEqualSplitSummary(expense));
      });
      if (result.syncedCount) setLocalStatus('장부에 저장했어요.');
      if (!result.attemptedCount && !result.pendingCount && !result.failedCount)
        setLocalStatus('장부에서 저장 결과를 확인해주세요.');
      if (result.failedCount) setLocalStatus('기기에 보관했어요. 장부나 정산에서 저장 상태를 확인해주세요.');
    } catch (error) {
      if (!submitted.current && (await handleAuthError(error))) return;
      if (!submitted.current) setFormMessage('기기에 저장하지 못했어요. 다시 시도해주세요.');
    } finally {
      submitting.current = false;
      setSaving(false);
    }
  };

  const returnFromQuickExpense = (returnDayId?: string | null) => {
    if (!tripId || !date) {
      router.replace('/');
      return;
    }
    router.replace(
      resolveQuickExpenseReturnPath({ tripId, date, returnTo: returnToParam, returnDayId: returnDayId ?? undefined }),
    );
  };

  const backToDay = () => {
    returnFromQuickExpense(routeReturnDayId);
  };

  const completeSavedExpense = () => {
    returnFromQuickExpense(selectedTripDayId ?? routeReturnDayId);
  };

  const goToLogin = () => {
    router.replace('/login');
  };

  const viewModel =
    state.status === 'success'
      ? buildQuickExpenseViewModel({
          amountInput,
          currency: state.currency,
          itinerary: state.itinerary,
          itineraries: state.itineraries,
          participants: state.participants,
          selectedItemId,
          selectedSplitParticipantIds,
          selectedTripDayId,
          selectedTripPlaceId,
          allowTitleOnly: true,
          shouldChooseItem: false,
        })
      : null;

  return {
    acceptReceiptDraft,
    amountInput,
    backToDay,
    clearReceiptDraft,
    clearTripDay,
    completeSavedExpense,
    createReceiptPlaceCandidate,
    errors,
    paymentMethod,
    expenseCategory,
    expenseDateInput,
    formMessage,
    goToLogin,
    includeInSettlement,
    load,
    localStatus,
    manualSplitInputs,
    memoInput,
    payerParticipantId,
    receiptBusy,
    receiptDraft,
    receiptMessage,
    receiptPlaceBusy,
    savedSummary,
    saving,
    selectCurrency,
    paymentRows,
    ownerUserId: scope?.ownerUserId,
    allowMixed: originalFields.current.expenseKind !== 'public_fund',
    changePaymentRows: (rows: PaymentDraft[]) => {
      setPaymentRows(rows);
      if (rows.length) setPayerParticipantId(rows[0].participantId);
    },
    setPaymentMethod,
    selectTripPlace: (id: string | null) => {
      setSelectedTripPlaceId(id);
      setSelectedItemId(null);
      setErrors((current) => ({ ...current, item: undefined }));
      setFormMessage(null);
    },
    selectExpenseCategory,
    selectItem,
    selectPayer,
    selectTripDay,
    selectSplitPolicy,
    selectedItemId,
    selectedSplitParticipantIds,
    selectedTripDayId,
    selectedTripPlaceId,
    setMemoInput,
    splitPolicy,
    state,
    submit,
    titleInput,
    tripId,
    toggleIncludeInSettlement,
    toggleSplitParticipant,
    calculation,
    setCalculation,
    updateAmountInput,
    updateExpenseDateInput,
    updateManualSplitInput,
    updateTitleInput,
    viewModel,
  };
}

function expenseCategoryFromScheduleItems(items: ScheduleItem[], selectedItemId: string | null): ExpenseCategory {
  const placeType = selectedItemId ? items.find((item) => item.id === selectedItemId)?.place.placeType : null;
  switch (placeType) {
    case 'cafe':
    case 'food':
    case 'lodging':
    case 'shopping':
    case 'sights':
    case 'transport':
      return placeType;
    case 'etc':
    case null:
    case undefined:
      return 'etc';
    default: {
      const exhaustive: never = placeType;
      return exhaustive;
    }
  }
}

function receiptConfidenceLabel(confidence: string): string {
  if (confidence === 'high') {
    return '높음';
  }
  if (confidence === 'medium') {
    return '보통';
  }
  return '낮음';
}

function quickExpenseShellFailureState(status: 'auth' | 'notFound' | 'error'): QuickExpenseState {
  if (status === 'notFound') {
    return { status: 'notFound', message: quickExpenseFailureMessage(404) };
  }
  if (status === 'error') {
    return { status: 'error', message: quickExpenseFailureMessage() };
  }
  return { status };
}
