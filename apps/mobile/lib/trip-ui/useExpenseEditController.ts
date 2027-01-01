import { formatMoney } from '../trips/currencies';
import { previewSubmission } from '../trips/submission-preview';
import { getStoredAuthUser, runAuthenticatedRequest } from '../auth/client';
import { type PaymentDraft, parsePayments, restorePayments } from '../trips/expense-payments';
import { packCalculation, unpackCalculation, type Calculation } from '../trips/calculation';
import { useCallback, useRef, useState } from 'react';
import { Alert } from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';

import {
  TripsService,
  type ExpenseSubmission,
  type ExpenseSubmissionList,
  type UpdateExpenseRequest,
  type Expense,
  type ExpenseCategory,
  type PaymentMethod,
  type GetDayScheduleItemsResponse,
  type SupportedCurrency,
  type TripParticipantListItem,
} from '@i-um/api-contract';

import { clearStoredSessionOnAuthError, isApiStatus } from '../auth/errors';
import {
  deleteExpense,
  deleteTripExpense,
  getDayExpense,
  getTripExpense,
  updateExpense,
  updateTripExpense,
} from '../trips/expense-api';
import { listTripScheduleItems } from '../trips/itinerary-api';
import { listTripParticipants } from '../trips/trip-api';
import {
  buildExpenseEditInitialAmountInput,
  buildExpenseEditInitialManualSplitInputs,
  buildExpenseEditParticipantIds,
  buildExpenseEditViewModel,
  buildUpdateExpenseRequest,
  expenseDeleteFailureMessage,
  expenseSaveFailureMessage,
  type ExpenseEditFormErrors,
  type ExpenseEditViewModel,
} from '../trips/expense-edit';
import {
  resolveQuickExpenseItemDayId,
  toggleQuickExpenseSplitParticipant,
  type QuickExpenseManualSplitInput,
  type QuickExpenseSplitPolicy,
} from '../trips/quick-expense';
import { tripItineraryDayPath, tripSettlePath } from '../trips/routes';
import { resolveTripShellDetail } from '../trips/trip-shell-detail';
import { useTripShellState } from '../trips/trip-shell-context';
import { buildTripItinerariesFromTripScheduleItems } from '../trips/trip-map';

export type ExpenseEditState =
  | { status: 'loading' }
  | {
      status: 'success';
      expense: Expense;
      itinerary: GetDayScheduleItemsResponse | null;
      itineraries: GetDayScheduleItemsResponse[];
      participants: TripParticipantListItem[];
    }
  | { status: 'auth' }
  | { status: 'invalid' }
  | { status: 'notFound'; message: string }
  | { status: 'error'; message: string };

export function useExpenseEditController() {
  const {
    tripId: tripIdParam,
    date: dateParam,
    expenseId: expenseIdParam,
  } = useLocalSearchParams<{
    tripId?: string | string[];
    date?: string | string[];
    expenseId?: string | string[];
  }>();
  const tripId = Array.isArray(tripIdParam) ? tripIdParam[0] : tripIdParam;
  const date = Array.isArray(dateParam) ? dateParam[0] : dateParam;
  const expenseId = Array.isArray(expenseIdParam) ? expenseIdParam[0] : expenseIdParam;
  const shellState = useTripShellState();

  const [state, setState] = useState<ExpenseEditState>({ status: 'loading' });
  const loadGeneration = useRef(0);
  const [replyList, setReplyList] = useState<ExpenseSubmissionList>();
  const [review, setReview] = useState<ExpenseSubmission>();
  const [titleInput, setTitleInput] = useState('');
  const [calculation, setCalculation] = useState<Calculation>();
  const [amountInput, setAmountInput] = useState('');
  const [memoInput, setMemoInput] = useState('');
  const [payerParticipantId, setPayerParticipantId] = useState<string | null>(null);
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [selectedTripDayId, setSelectedTripDayId] = useState<string | null>(null);
  const [selectedTripPlaceId, setSelectedTripPlaceId] = useState<string | null>(null);
  const [selectedSplitParticipantIds, setSelectedSplitParticipantIds] = useState<string[]>([]);
  const [splitPolicy, setSplitPolicy] = useState<QuickExpenseSplitPolicy>('equal');
  const [manualSplitInputs, setManualSplitInputs] = useState<QuickExpenseManualSplitInput[]>([]);
  const [includeInSettlement, setIncludeInSettlement] = useState(true);
  const [currency, setCurrency] = useState<SupportedCurrency>('KRW');
  const [paymentRows, setPaymentRows] = useState<PaymentDraft[]>([]);
  const [ownerUserId, setOwnerUserId] = useState<string>();
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>();
  const [expenseCategory, setExpenseCategory] = useState<ExpenseCategory>('etc');
  const [errors, setErrors] = useState<ExpenseEditFormErrors>({});
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [formMessage, setFormMessage] = useState<string | null>(null);

  const handleAuthError = useCallback(async (error: unknown) => {
    if (!(await clearStoredSessionOnAuthError(error))) {
      return false;
    }

    setState({ status: 'auth' });
    return true;
  }, []);

  const load = useCallback(async () => {
    const generation = ++loadGeneration.current;
    if (!tripId || !expenseId) {
      setState({ status: 'invalid' });
      return;
    }

    setReview(undefined);
    setReplyList(undefined);
    setState({ status: 'loading' });
    setSaving(false);
    setDeleting(false);
    setErrors({});
    setFormMessage(null);

    const shellDetail = resolveTripShellDetail(shellState, tripId);
    if (shellDetail.status === 'pending') {
      return;
    }
    if (shellDetail.status !== 'success') {
      setState(expenseEditShellFailureState(shellDetail.status));
      return;
    }

    try {
      // Pin the reply version before fetching the editable expense. A later change
      // invalidates approval on the server even if it arrives during this load.
      const replies = await runAuthenticatedRequest(() => TripsService.listExpenseSubmissions(tripId, expenseId)).catch(
        () => undefined,
      );
      const [expenseResponse, scheduleResponse, participantsResponse] = await Promise.all([
        date ? getDayExpense(tripId, date, expenseId) : getTripExpense(tripId, expenseId),
        listTripScheduleItems(tripId),
        listTripParticipants(tripId),
      ]);
      const expense = expenseResponse.expense;
      const actor = await getStoredAuthUser();
      if (generation !== loadGeneration.current) return;
      setReplyList(replies);
      setOwnerUserId(actor?.id);
      setPaymentRows(restorePayments(expense.payments, expense.currency));
      const itineraries = buildTripItinerariesFromTripScheduleItems(shellDetail.detail.days, scheduleResponse);
      const itinerary = date ? (itineraries.find((candidate) => candidate.day.id === date) ?? null) : null;
      const participantIDs = new Set(participantsResponse.participants.map((participant) => participant.participantId));
      const itemIDs = new Set(itineraries.flatMap((candidate) => candidate.scheduleItems.map((item) => item.id)));
      const selectedItemId =
        expense.scheduleItemId && itemIDs.has(expense.scheduleItemId) ? expense.scheduleItemId : null;
      const selectedTripPlaceId = selectedItemId ? null : (expense.place?.tripPlaceId ?? null);
      setTitleInput(expense.title ?? (expense.anchorType === 'trip' ? expense.displayTitle : ''));
      const restored = unpackCalculation(expense.calculation, expense);
      setCalculation(restored);
      setAmountInput(buildExpenseEditInitialAmountInput(expense));
      setCurrency(expense.currency);
      setPaymentMethod(expense.paymentMethod);
      setExpenseCategory(expense.expenseCategory);
      setMemoInput(expense.memo ?? '');
      setPayerParticipantId(
        expense.payer.participantId && participantIDs.has(expense.payer.participantId)
          ? expense.payer.participantId
          : null,
      );
      setSelectedItemId(selectedItemId);
      setSelectedTripPlaceId(selectedTripPlaceId);
      setSelectedTripDayId(resolveQuickExpenseItemDayId(itineraries, selectedItemId) ?? expense.tripDayId ?? null);
      setSelectedSplitParticipantIds([
        ...new Set([
          ...buildExpenseEditSelectedSplitParticipantIds(expense, participantsResponse.participants),
          ...(restored?.lodging?.nights.flatMap((night) =>
            night.participantIds.filter((id) => participantIDs.has(id)),
          ) ?? []),
        ]),
      ]);
      setSplitPolicy(expense.splitPolicy === 'manual' ? 'manual' : 'equal');
      setIncludeInSettlement(expense.includeInSettlement);
      setManualSplitInputs(
        buildExpenseEditInitialManualSplitInputs(expense, expense.currency, participantsResponse.participants),
      );
      setState({ status: 'success', expense, itinerary, itineraries, participants: participantsResponse.participants });
    } catch (error) {
      if (generation !== loadGeneration.current) return;
      if (await handleAuthError(error)) {
        return;
      }
      if (isApiStatus(error, 403, 404)) {
        setState({ status: 'notFound', message: '여행이나 지출을 더 이상 사용할 수 없어요. 다시 불러와주세요.' });
        return;
      }
      setState({ status: 'error', message: '지출 정보를 불러올 수 없어요. 잠시 후 다시 시도해주세요.' });
    }
  }, [date, expenseId, handleAuthError, shellState, tripId]);

  useFocusEffect(
    useCallback(() => {
      void load();
      return () => {
        loadGeneration.current++;
      };
    }, [load]),
  );

  const submitSave = useCallback(async () => {
    if (state.status !== 'success' || !tripId || !expenseId || saving || deleting) {
      return;
    }
    const isTripLevel = state.itinerary === null;
    if (!isTripLevel && !date) {
      return;
    }
    const tripDayId = date ?? '';

    const activeManualSplitInputs = manualSplitInputs.filter((input) =>
      selectedSplitParticipantIds.includes(input.participantId),
    );
    const validation = buildUpdateExpenseRequest({
      amountInput,
      currency,
      expenseCategory,
      paymentMethod: paymentRows.length ? undefined : paymentMethod,
      splitPolicy,
      payerParticipantId,
      memoInput,
      participantIds: buildExpenseEditParticipantIds(state.participants, selectedSplitParticipantIds),
      manualSplitInputs: activeManualSplitInputs,
      scheduleItemId: selectedItemId,
      tripPlaceId: selectedItemId ? null : selectedTripPlaceId,
      titleInput,
      includeInSettlement,
    });
    if (!validation.ok) {
      setErrors(validation.errors);
      setFormMessage(null);
      return;
    }

    let payments;
    try {
      payments =
        parsePayments(paymentRows, currency, validation.request.amountMinor) ??
        (state.expense.payments?.length ? [] : undefined);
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
    const request = {
      ...validation.request,
      ...(review && { approveSubmissionId: review.id }),
      ...(payments && { payments }),
      ...(savedCalculation && { calculation: savedCalculation }),
    };
    setSaving(true);
    setErrors({});
    setFormMessage(null);
    try {
      if (isTripLevel) {
        await updateTripExpense(tripId, expenseId, request);
        router.replace(tripSettlePath(tripId));
      } else {
        const targetTripDayId =
          resolveQuickExpenseItemDayId(state.itineraries, selectedItemId) ?? selectedTripDayId ?? tripDayId;
        await updateExpense(tripId, targetTripDayId, expenseId, request);
        router.replace(tripItineraryDayPath(tripId, targetTripDayId));
      }
    } catch (error) {
      if (await handleAuthError(error)) {
        return;
      }
      setFormMessage(
        review && isApiStatus(error, 409)
          ? '지출이나 답장이 바뀌었어요. 다시 불러와 검토해 주세요.'
          : expenseSaveFailureMessage(),
      );
    } finally {
      setSaving(false);
    }
  }, [
    review,
    calculation,
    amountInput,
    currency,
    date,
    deleting,
    paymentRows,
    paymentMethod,
    expenseCategory,
    expenseId,
    handleAuthError,
    includeInSettlement,
    manualSplitInputs,
    memoInput,
    payerParticipantId,
    saving,
    selectedItemId,
    selectedSplitParticipantIds,
    selectedTripPlaceId,
    selectedTripDayId,
    splitPolicy,
    state,
    titleInput,
    tripId,
  ]);

  const submitDelete = useCallback(async () => {
    if (state.status !== 'success' || !tripId || !expenseId || saving || deleting) {
      return;
    }
    const isTripLevel = state.itinerary === null;
    if (!isTripLevel && !date) {
      return;
    }
    const tripDayId = date ?? '';

    setDeleting(true);
    setFormMessage(null);
    try {
      if (isTripLevel) {
        await deleteTripExpense(tripId, expenseId);
        router.replace(tripSettlePath(tripId));
      } else {
        await deleteExpense(tripId, tripDayId, expenseId);
        router.replace(tripItineraryDayPath(tripId, tripDayId));
      }
    } catch (error) {
      if (await handleAuthError(error)) {
        return;
      }
      setFormMessage(expenseDeleteFailureMessage());
    } finally {
      setDeleting(false);
    }
  }, [date, deleting, expenseId, handleAuthError, saving, state, tripId]);

  const selectCurrency = useCallback((value: SupportedCurrency) => {
    setCalculation(undefined);
    setCurrency(value);
    setErrors((current) => ({ ...current, amount: undefined }));
    setFormMessage(null);
  }, []);

  const selectExpenseCategory = useCallback((value: ExpenseCategory) => {
    setExpenseCategory(value);
    setFormMessage(null);
  }, []);

  const selectTripDay = useCallback((tripDayId: string) => {
    setSelectedTripDayId(tripDayId);
    setSelectedItemId(null);
    setSelectedTripPlaceId(null);
    setErrors((current) => ({ ...current, item: undefined }));
    setFormMessage(null);
  }, []);

  const clearTripDay = useCallback(() => {
    setSelectedTripDayId(null);
    setSelectedItemId(null);
    setSelectedTripPlaceId(null);
    setErrors((current) => ({ ...current, item: undefined }));
    setFormMessage(null);
  }, []);

  const selectItem = useCallback(
    (itemId: string | null) => {
      setSelectedItemId(itemId);
      setSelectedTripPlaceId(null);
      if (state.status === 'success') {
        setSelectedTripDayId(resolveQuickExpenseItemDayId(state.itineraries, itemId) ?? selectedTripDayId);
      }
      setErrors((current) => ({ ...current, item: undefined }));
      setFormMessage(null);
    },
    [selectedTripDayId, state],
  );

  const toggleSplitParticipant = useCallback((participantId: string) => {
    setSelectedSplitParticipantIds((current) => toggleQuickExpenseSplitParticipant(current, participantId));
    setErrors((current) => ({ ...current, participants: undefined }));
    setFormMessage(null);
  }, []);

  const updateManualSplitInput = useCallback((participantId: string, amount: string) => {
    setManualSplitInputs((current) => {
      const existing = current.find((split) => split.participantId === participantId);
      if (!existing) {
        return [...current, { participantId, amountInput: amount }];
      }
      return current.map((split) =>
        split.participantId === participantId ? { ...split, amountInput: amount } : split,
      );
    });
    setErrors((current) => ({ ...current, participants: undefined }));
    setFormMessage(null);
  }, []);

  const confirmDelete = useCallback(() => {
    Alert.alert('이 지출을 삭제할까요?', '삭제하면 되돌릴 수 없어요.', [
      { text: '취소', style: 'cancel' },
      { text: '삭제', style: 'destructive', onPress: () => void submitDelete() },
    ]);
  }, [submitDelete]);

  const goBack = () => {
    router.back();
  };

  let viewModel: ExpenseEditViewModel | null = null;
  if (state.status === 'success') {
    viewModel = buildExpenseEditViewModel({
      amountInput,
      currency,
      expense: state.expense,
      expenseCategory,
      itinerary: state.itinerary,
      itineraries: state.itineraries,
      memoInput,
      participants: state.participants,
      selectedItemId,
      selectedPayerParticipantId: payerParticipantId,
      selectedSplitParticipantIds,
      selectedTripDayId,
    });
  }

  async function approveReply(request: UpdateExpenseRequest) {
    if (
      state.status !== 'success' ||
      !state.expense.canEditCalculation ||
      !request.approveSubmissionId ||
      saving ||
      deleting
    )
      return;
    setSaving(true);
    try {
      const { tripId, id, tripDayId } = state.expense;
      if (tripDayId) await updateExpense(tripId, tripDayId, id, request);
      else await updateTripExpense(tripId, id, request);
      await load();
    } finally {
      setSaving(false);
    }
  }

  function loadReply(reply: ExpenseSubmission) {
    if (
      state.status !== 'success' ||
      !state.expense.canEditCalculation ||
      reply.version !== replyList?.version ||
      reply.status !== 'pending'
    )
      return;
    const preview = previewSubmission(state.expense, reply);
    setReview(reply);
    if (preview) {
      setSplitPolicy('manual');
      setCalculation(preview.calculation);
      setManualSplitInputs(preview.rows);
      setSelectedSplitParticipantIds(preview.rows.map((p) => p.participantId));
      const changes = preview.rows
        .map((row) => {
          const person = state.participants.find((p) => p.participantId === row.participantId);
          const before =
            state.expense.splits.find((s) => s.participant.participantId === row.participantId)?.amountMinor ?? 0;
          return person && before !== row.amountMinor
            ? person.displayName +
                ' ' +
                formatMoney(before, state.expense.currency) +
                ' → ' +
                formatMoney(row.amountMinor, state.expense.currency)
            : null;
        })
        .filter(Boolean);
      setFormMessage(['답장을 불러왔어요. 부담액을 확인하고 저장해 주세요.', ...changes].join('\n'));
    } else {
      setFormMessage('답장의 품목·사유를 확인하고 사람별 부담액을 입력한 뒤 저장해 주세요.');
    }
  }
  return {
    expenseId,
    replyList,
    review,
    loadReply,
    approveReply,
    amountInput,
    paymentMethod,
    paymentRows,
    payerParticipantId,
    ownerUserId,
    changePaymentRows: (rows: PaymentDraft[]) => {
      setPaymentRows(rows);
      if (rows.length) setPayerParticipantId(rows[0].participantId);
    },
    setPaymentMethod,
    tripId,
    selectedTripPlaceId,
    confirmDelete,
    deleting,
    errors,
    expenseCategory,
    formMessage,
    goBack,
    includeInSettlement,
    load,
    manualSplitInputs,
    memoInput,
    saving,
    clearTripDay,
    selectCurrency,
    selectTripPlace: (id: string | null) => {
      setSelectedTripPlaceId(id);
      setSelectedItemId(null);
      setErrors((current) => ({ ...current, item: undefined }));
      setFormMessage(null);
    },
    selectExpenseCategory,
    selectItem,
    selectTripDay,
    selectedSplitParticipantIds,
    selectedTripDayId,
    calculation,
    setCalculation,
    setAmountInput: (value: string) => {
      setCalculation(undefined);
      setAmountInput(value);
    },
    setIncludeInSettlement,
    setMemoInput,
    setPayerParticipantId: (id: string) => {
      setPayerParticipantId(id);
      setPaymentRows((rows) =>
        rows.map((r, i) => (i === 0 ? { ...r, participantId: id, walletSource: undefined } : r)),
      );
    },
    setSplitPolicy,
    setTitleInput,
    splitPolicy,
    state,
    submitSave,
    titleInput,
    toggleSplitParticipant,
    updateManualSplitInput,
    viewModel,
  };
}

function expenseEditShellFailureState(status: 'auth' | 'notFound' | 'error'): ExpenseEditState {
  if (status === 'auth') {
    return { status: 'auth' };
  }
  if (status === 'notFound') {
    return { status: 'notFound', message: '여행이나 지출을 더 이상 사용할 수 없어요. 다시 불러와주세요.' };
  }
  return { status: 'error', message: '지출 정보를 불러올 수 없어요. 잠시 후 다시 시도해주세요.' };
}

function buildExpenseEditSelectedSplitParticipantIds(
  expense: Expense,
  participants: TripParticipantListItem[],
): string[] {
  const availableParticipantIds = new Set(participants.map((participant) => participant.participantId));
  const splitParticipantIds = expense.splits
    .map((split) => split.participant.participantId)
    .filter(
      (participantId): participantId is string => participantId !== null && availableParticipantIds.has(participantId),
    );
  return splitParticipantIds.length > 0 ? splitParticipantIds : buildExpenseEditParticipantIds(participants);
}
