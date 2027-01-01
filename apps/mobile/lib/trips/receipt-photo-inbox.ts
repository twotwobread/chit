import type { ReceiptOCRTextPart } from './receipt-ocr';
import {
  candidateRequest,
  validateCandidate,
  type ReceiptReview,
  type ReceiptCandidate,
  type ReceiptCandidateInput,
  type ReceiptSplit,
} from './receipt-candidates';
import type { CreateTripExpenseRequest, ExpenseReceiptDraft } from '@i-um/api-contract';

type Store = {
  getItem: (key: string) => Promise<string | null>;
  setItem: (key: string, value: string) => Promise<void>;
};

/** Durable file storage for captured photos. `keep` copies a temporary capture into app-private storage. */
export type ReceiptPhotoFiles = {
  keep: (sourceUri: string, id: string) => Promise<string>;
  discard: (uri: string) => Promise<void>;
};

export type ReceiptPhotoFailure =
  | 'network'
  | 'unreadable'
  | 'unsupported-language'
  | 'too-large'
  | 'storage'
  | 'pending'
  | 'inactive';

export type ReceiptPhoto = {
  id: string;
  uri: string;
  source: string;
  capturedAt: string;
  failure?: ReceiptPhotoFailure;
  submittedParts?: ReceiptOCRTextPart[];
  /** Analyzed draft kept until it is safely in the draft inbox, so a crash never forces a second upload. */
  draft?: ExpenseReceiptDraft;
};

export type ReceiptPhotoSubmitResult =
  | { status: 'submitted'; draft: ExpenseReceiptDraft }
  | { status: 'failed'; reason: ReceiptPhotoFailure }
  | { status: 'busy' }
  | { status: 'missing' };

export class ReceiptPhotoAnalysisError extends Error {
  readonly reason: Exclude<ReceiptPhotoFailure, 'storage'>;
  constructor(reason: Exclude<ReceiptPhotoFailure, 'storage'>) {
    super(reason);
    this.name = 'ReceiptPhotoAnalysisError';
    this.reason = reason;
  }
}

export function receiptPhotoFailureCopy(reason: ReceiptPhotoFailure | undefined) {
  switch (reason) {
    case 'pending':
      return '영수증을 분석하고 있어요. 잠시 뒤 다시 확인해 주세요.';
    case 'inactive':
      return '이 촬영의 초안은 다시 열 수 없어요. 새로 촬영하거나 직접 입력해 주세요.';
    case 'network':
      return '분석하지 못했어요. 연결되면 다시 분석해 주세요.';
    case 'unreadable':
      return '글자를 읽지 못했어요. 삭제하고 다시 찍거나 직접 입력해 주세요.';
    case 'unsupported-language':
      return '한국어 영수증만 분석할 수 있어요. 직접 입력해 주세요.';
    case 'too-large':
      return '이미지가 10MB를 넘어 분석할 수 없어요. 다시 찍어 주세요.';
    case 'storage':
      return '분석은 끝났어요. 다시 분석을 누르면 미정리 영수증으로 옮겨요.';
    default:
      return '';
  }
}

type DraftSink = { add: (draft: ExpenseReceiptDraft) => Promise<unknown> };

const pending = new Map<string, Promise<void>>();
const confirmations = new Map<string, Promise<void>>();
const inflight = new Set<string>();

export function newReceiptCaptureId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}

const photoKeyPrefix = 'chit.receiptPhotos.1.';

export function storedPhotoTrips(keys: readonly string[], user: string): string[] {
  return keys.flatMap((key) => {
    if (!key.startsWith(photoKeyPrefix)) return [];
    try {
      const scope: unknown = JSON.parse(key.slice(photoKeyPrefix.length));
      return Array.isArray(scope) && scope.length === 2 && scope[0] === user && typeof scope[1] === 'string' && scope[1]
        ? [scope[1]]
        : [];
    } catch {
      return [];
    }
  });
}

export function receiptPhotoInbox(
  db: Store,
  files: ReceiptPhotoFiles,
  user: string,
  trip: string,
  {
    now = Date.now,
    newId = newReceiptCaptureId,
    tripName,
  }: { now?: () => number; newId?: () => string; tripName?: string } = {},
) {
  if (!user || !trip) throw new Error('Missing owner');
  const key = photoKeyPrefix + JSON.stringify([user, trip]);

  function validate(p: ReceiptPhoto) {
    if (
      !p ||
      typeof p.id !== 'string' ||
      !p.id ||
      typeof p.uri !== 'string' ||
      typeof p.source !== 'string' ||
      typeof p.capturedAt !== 'string' ||
      (p.failure != null && typeof p.failure !== 'string') ||
      (p.draft != null && (typeof p.draft.id !== 'string' || p.draft.tripId !== trip))
    )
      throw new Error('Invalid photo');
  }

  function transaction<T>(edit: (state: ReceiptReview) => T | Promise<T>) {
    const result = (pending.get(key) ?? Promise.resolve()).then(async () => {
      const raw = await db.getItem(key);
      const saved = raw === null ? [] : JSON.parse(raw);
      // Existing photo-only inboxes are upgraded on their next edit.
      const state: ReceiptReview = Array.isArray(saved) ? { photos: saved, candidates: [] } : saved;
      if (!Array.isArray(state?.photos) || !Array.isArray(state.candidates)) throw new Error('Invalid inbox');
      state.photos.forEach(validate);
      for (const c of state.candidates) {
        validateCandidate(c, state.photos);
        if (
          !c.id ||
          !['pending', 'sending', 'confirmed'].includes(c.status) ||
          (c.status === 'sending' && (!c.request || c.kind !== 'purchase')) ||
          (c.status === 'confirmed' && c.kind === 'purchase' && !c.expenseId)
        )
          throw new Error('Invalid candidate');
      }
      const before = JSON.stringify(state);
      const value = await edit(state);
      const after = JSON.stringify(state);
      if (after !== before) {
        if (tripName) state.tripName = tripName;
        await db.setItem(key, JSON.stringify(state));
      }
      return value;
    });
    const done = result.then(
      () => {},
      () => {},
    );
    pending.set(key, done);
    void done.then(() => {
      if (pending.get(key) === done) pending.delete(key);
    });
    return result;
  }

  const review = () => transaction((state) => state);
  function change(edit: (photos: ReceiptPhoto[]) => ReceiptPhoto[] | Promise<ReceiptPhoto[]>) {
    return transaction(async (state) => (state.photos = await edit(state.photos)));
  }

  function find(state: ReceiptReview, id: string) {
    const candidate = state.candidates.find((c) => c.id === id);
    if (!candidate) throw new Error('후보를 다시 열어 주세요.');
    return candidate;
  }

  function checkPhotos(state: ReceiptReview, ids: string[]) {
    if (ids.some((id) => inflight.has(key + '\n' + id) || state.photos.some((p) => p.id === id && p.draft)))
      throw new Error('분석 중인 사진이에요.');
  }

  function saveCandidate(input: ReceiptCandidateInput, id?: string) {
    return transaction((state) => {
      validateCandidate(input, state.photos);
      checkPhotos(state, input.photoIds);
      if (id) {
        const c = find(state, id);
        if (c.status !== 'pending') throw new Error('이미 확정 처리한 거래예요.');
        return Object.assign(c, input);
      }
      const candidate: ReceiptCandidate = { ...input, id: newId(), status: 'pending' };
      state.candidates.push(candidate);
      return candidate;
    });
  }

  function linkPhotos(id: string, photoIds: string[]) {
    return transaction((state) => {
      const c = find(state, id);
      validateCandidate({ ...c, photoIds }, state.photos);
      checkPhotos(state, photoIds);
      c.photoIds = photoIds;
    });
  }

  function removeCandidate(id: string) {
    return transaction((state) => {
      if (find(state, id).status === 'sending') throw new Error('먼저 저장 결과를 확인해 주세요.');
      state.candidates = state.candidates.filter((c) => c.id !== id);
    });
  }

  function confirmCandidate(
    id: string,
    split: ReceiptSplit,
    send: (request: CreateTripExpenseRequest) => Promise<string>,
  ) {
    const lock = JSON.stringify([key, id]);
    const current = confirmations.get(lock);
    if (current) return current;
    const promise = confirm(id, split, send).finally(() => confirmations.delete(lock));
    confirmations.set(lock, promise);
    return promise;
  }

  async function confirm(
    id: string,
    split: ReceiptSplit,
    send: (request: CreateTripExpenseRequest) => Promise<string>,
  ) {
    const request = await transaction((state) => {
      const candidate = find(state, id);
      if (candidate.status === 'confirmed') return;
      if (candidate.kind === 'topup') {
        candidate.status = 'confirmed';
        return;
      }
      candidate.request ??= candidateRequest(candidate, split);
      candidate.status = 'sending';
      return candidate.request;
    });
    if (!request) return;
    // Freeze the original payload until the server acknowledges this request ID.
    let expenseId: string;
    try {
      expenseId = await send(request);
    } catch (error) {
      if (error && typeof error === 'object' && 'status' in error && [400, 422].includes(Number(error.status))) {
        await transaction((state) => {
          const candidate = find(state, id);
          candidate.status = 'pending';
          delete candidate.request;
        });
        throw new Error('결제일과 참여자를 확인한 뒤 다시 확정해 주세요.');
      }
      throw error;
    }
    await transaction((state) => {
      const candidate = find(state, id);
      candidate.expenseId = expenseId;
      candidate.status = 'confirmed';
      delete candidate.request;
    });
  }

  const patch = (id: string, fields: Partial<ReceiptPhoto>) =>
    change((rows) => rows.map((p) => (p.id === id ? { ...p, ...fields } : p)));

  const list = () => change((rows) => rows);

  async function remove(id: string) {
    let uri: string | undefined;
    const rows = await transaction((state) => {
      if (state.candidates.some((c) => c.photoIds.includes(id))) throw new Error('거래 후보에 연결된 사진이에요.');
      const all = state.photos;
      uri = all.find((p) => p.id === id)?.uri;
      return (state.photos = all.filter((p) => p.id !== id));
    });
    if (uri) await files.discard(uri).catch(() => undefined);
    return rows;
  }

  async function add(sourceUri: string) {
    let copied: string | undefined;
    try {
      const rows = await change(async (all) => {
        if (all.some((p) => p.source === sourceUri)) return all;
        const id = newId();
        copied = await files.keep(sourceUri, id);
        return [...all, { id, uri: copied, source: sourceUri, capturedAt: new Date(now()).toISOString() }];
      });
      if (copied) await files.discard(sourceUri).catch(() => undefined);
      return rows;
    } catch (error) {
      if (copied) await files.discard(copied).catch(() => undefined);
      throw error;
    }
  }

  async function submit(
    id: string,
    analyze: (
      photo: ReceiptPhoto,
      saveParts: (parts: ReceiptOCRTextPart[]) => Promise<void>,
    ) => Promise<ExpenseReceiptDraft>,
    drafts: DraftSink,
  ): Promise<ReceiptPhotoSubmitResult> {
    const lock = key + '\n' + id;
    if (inflight.has(lock)) return { status: 'busy' };
    inflight.add(lock);
    try {
      const state = await review();
      if (state.candidates.some((c) => c.photoIds.includes(id))) return { status: 'busy' };
      const photo = state.photos.find((p) => p.id === id);
      if (!photo) return { status: 'missing' };
      if (photo.failure === 'inactive') return { status: 'failed', reason: 'inactive' };
      let draft = photo.draft && Date.parse(photo.draft.expiresAt) > now() ? photo.draft : undefined;
      if (!draft) {
        try {
          draft = await analyze(photo, async (submittedParts) => {
            const saved = await patch(id, { submittedParts });
            if (!saved.some((row) => row.id === id)) throw new Error('Photo removed');
          });
        } catch (error) {
          const reason = error instanceof ReceiptPhotoAnalysisError ? error.reason : 'network';
          await patch(id, { failure: reason, draft: undefined });
          return { status: 'failed', reason };
        }
        const saved = await patch(id, { failure: undefined, draft, submittedParts: undefined });
        if (!saved.some((p) => p.id === id)) return { status: 'missing' };
      }
      try {
        await drafts.add(draft);
      } catch {
        await patch(id, { failure: 'storage' }).catch(() => undefined);
        return { status: 'failed', reason: 'storage' };
      }
      await remove(id);
      return { status: 'submitted', draft };
    } finally {
      inflight.delete(lock);
    }
  }

  return { list, add, remove, submit, review, saveCandidate, confirmCandidate, removeCandidate, linkPhotos };
}
