import type { ReceiptOCRTextPart } from './receipt-ocr';
import type { ExpenseReceiptDraft } from '@i-um/api-contract';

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
const inflight = new Set<string>();

export function newReceiptCaptureId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}

export function receiptPhotoInbox(
  db: Store,
  files: ReceiptPhotoFiles,
  user: string,
  trip: string,
  { now = Date.now, newId = newReceiptCaptureId }: { now?: () => number; newId?: () => string } = {},
) {
  if (!user || !trip) throw new Error('Missing owner');
  const key = 'chit.receiptPhotos.1.' + JSON.stringify([user, trip]);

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

  function change(edit: (all: ReceiptPhoto[]) => ReceiptPhoto[] | Promise<ReceiptPhoto[]>) {
    const result = (pending.get(key) ?? Promise.resolve()).then(async () => {
      const raw = await db.getItem(key);
      const saved: ReceiptPhoto[] = raw === null ? [] : JSON.parse(raw);
      if (!Array.isArray(saved)) throw new Error('Invalid inbox');
      saved.forEach(validate);
      const next = await edit(saved);
      if (JSON.stringify(next) !== (raw ?? '[]')) await db.setItem(key, JSON.stringify(next));
      return next;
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

  const patch = (id: string, fields: Partial<ReceiptPhoto>) =>
    change((rows) => rows.map((p) => (p.id === id ? { ...p, ...fields } : p)));

  const list = () => change((rows) => rows);

  async function remove(id: string) {
    let uri: string | undefined;
    const rows = await change((all) => {
      uri = all.find((p) => p.id === id)?.uri;
      return all.filter((p) => p.id !== id);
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
      const photo = (await list()).find((p) => p.id === id);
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

  return { list, add, remove, submit };
}
