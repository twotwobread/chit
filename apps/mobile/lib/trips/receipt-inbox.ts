import type { ExpenseReceiptDraft } from '@i-um/api-contract';
import { isSupportedCurrency } from './currencies';
type Store = {
  getItem: (key: string) => Promise<string | null>;
  setItem: (key: string, value: string) => Promise<void>;
};
const pending = new Map<string, Promise<void>>();

export function receiptInbox(db: Store, user: string, trip: string, now = Date.now) {
  if (!user || !trip) throw new Error('Missing owner');
  const key = 'chit.receipts.1.' + JSON.stringify([user, trip]);
  function validate(d: ExpenseReceiptDraft) {
    const e = d?.extraction;
    if (
      !d?.id ||
      typeof d.id !== 'string' ||
      d.tripId !== trip ||
      !Number.isFinite(Date.parse(d.expiresAt)) ||
      !e ||
      !Array.isArray(e.warnings) ||
      [
        e.merchantName,
        e.expenseDate,
        e.expenseTitle,
        e.placeCandidateName,
        e.merchantAddress,
        e.placeCandidateAddress,
      ].some((v) => v != null && typeof v !== 'string') ||
      (e.currency != null && !isSupportedCurrency(e.currency)) ||
      (e.totalAmountMinor != null && !Number.isSafeInteger(e.totalAmountMinor))
    )
      throw new Error('Invalid draft');
  }
  function change(edit: (all: ExpenseReceiptDraft[]) => ExpenseReceiptDraft[]) {
    const result = (pending.get(key) ?? Promise.resolve()).then(async () => {
      const raw = await db.getItem(key);
      const saved: ExpenseReceiptDraft[] = raw === null ? [] : JSON.parse(raw);
      if (!Array.isArray(saved)) throw new Error('Invalid inbox');
      saved.forEach(validate);
      const next = edit(saved.filter((d) => Date.parse(d.expiresAt) > now()));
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
  return {
    list: () => change((rows) => rows),
    add: (draft: ExpenseReceiptDraft) =>
      change((rows) => {
        validate(draft);
        if (Date.parse(draft.expiresAt) <= now()) throw new Error('Expired');
        return rows.some((d) => d.id === draft.id) ? rows : [...rows, draft];
      }),
    remove: (id: string) => change((rows) => rows.filter((d) => d.id !== id)),
  };
}

export function reviewHints(draft: ExpenseReceiptDraft, all: ExpenseReceiptDraft[]) {
  const e = draft.extraction;
  const hints = [];
  if (/충전|환전|top[ -]?up/i.test([e.merchantName, e.expenseTitle].join(' '))) hints.push('충전·환전 확인');
  if (
    e.currency &&
    e.expenseDate &&
    e.totalAmountMinor != null &&
    all.some(
      (d) =>
        d.id !== draft.id &&
        d.extraction.totalAmountMinor === e.totalAmountMinor &&
        d.extraction.currency === e.currency &&
        d.extraction.expenseDate === e.expenseDate,
    )
  )
    hints.push('중복 확인');
  return hints;
}
