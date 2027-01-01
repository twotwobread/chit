import type { CreateTripExpenseRequest, SupportedCurrency } from '@i-um/api-contract';
import { isSupportedCurrency } from './currencies';
import { buildCreateTripExpenseRequest, formatAmountInput } from './quick-expense';
import type { ReceiptPhoto } from './receipt-photo-inbox';

export type ReceiptCandidateInput = {
  title: string;
  amountMinor: number;
  currency: SupportedCurrency;
  kind: 'purchase' | 'topup';
  photoIds: string[];
};

export type ReceiptCandidate = ReceiptCandidateInput & {
  id: string;
  status: 'pending' | 'sending' | 'confirmed';
  request?: CreateTripExpenseRequest;
  expenseId?: string;
};

export type ReceiptReview = { tripName?: string; photos: ReceiptPhoto[]; candidates: ReceiptCandidate[] };
export type ReceiptSplit = { expenseDate: string; payerParticipantId: string; participantIds: string[] };

export function validateCandidate(input: ReceiptCandidateInput, photos: ReceiptPhoto[]) {
  if (
    !input.title.trim() ||
    !Number.isSafeInteger(input.amountMinor) ||
    input.amountMinor <= 0 ||
    !isSupportedCurrency(input.currency) ||
    !['purchase', 'topup'].includes(input.kind) ||
    !Array.isArray(input.photoIds) ||
    !input.photoIds.length ||
    new Set(input.photoIds).size !== input.photoIds.length ||
    input.photoIds.some((id) => !photos.some((p) => p.id === id))
  )
    throw new Error('거래 내용과 연결할 사진을 확인해 주세요.');
}

export function candidateRequest(candidate: ReceiptCandidate, split: ReceiptSplit) {
  const built = buildCreateTripExpenseRequest({
    ...split,
    currency: candidate.currency,
    titleInput: candidate.title,
    amountInput: formatAmountInput(candidate.amountMinor, candidate.currency),
    selectedTripDayId: null,
    scheduleItemId: null,
    splitPolicy: 'equal',
    manualSplitInputs: [],
    memoInput: '',
    includeInSettlement: true,
  });
  if (!built.ok) throw new Error(Object.values(built.errors).join(' '));
  return { ...built.request, requestId: 'receipt-' + candidate.id };
}

export function remainingReceiptCount({ photos, candidates }: ReceiptReview) {
  return (
    candidates.filter((c) => c.status !== 'confirmed').length +
    photos.filter((p) => !candidates.some((c) => c.photoIds.includes(p.id))).length
  );
}
