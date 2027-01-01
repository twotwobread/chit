// Private, account-scoped, on-device "가고 싶은 곳" notes. Never sent to the server.
export type WishlistNote = { id: string; text: string; createdAt: string };
type Store = { getItem(k: string): Promise<string | null>; setItem(k: string, v: string): Promise<void> };

export const WISHLIST_MAX_NOTES = 100;
export const WISHLIST_MAX_LENGTH = 500;

export function normalizeWishlistText(text: string): string {
  return text.replace(/\s+/g, ' ').trim().slice(0, WISHLIST_MAX_LENGTH);
}

function dupKey(text: string): string {
  if (wishlistLink(text)) return normalizeWishlistText(text);
  return normalizeWishlistText(text).toLowerCase().replace(/\/+$/, '');
}

export function wishlistLink(text: string): string | null {
  return text.match(/https:\/\/[^\s]+/)?.[0] ?? null;
}

/** Value to place into the existing import input: link if present, otherwise the text for manual search. */
export function wishlistImportValue(note: WishlistNote): { kind: 'link' | 'text'; value: string } {
  const link = wishlistLink(note.text);
  return link ? { kind: 'link', value: link } : { kind: 'text', value: note.text };
}

function valid(n: unknown): n is WishlistNote {
  const x = n as WishlistNote;
  return (
    !!x &&
    typeof x.id === 'string' &&
    !!x.id &&
    typeof x.text === 'string' &&
    !!x.text.trim() &&
    typeof x.createdAt === 'string'
  );
}

export function addWishlistNote(
  notes: WishlistNote[],
  text: string,
  id: string,
  now: Date,
): { notes: WishlistNote[]; result: 'added' | 'empty' | 'duplicate' | 'full' } {
  const clean = normalizeWishlistText(text);
  if (!clean) return { notes, result: 'empty' };
  if (notes.some((n) => dupKey(n.text) === dupKey(clean))) return { notes, result: 'duplicate' };
  if (notes.length >= WISHLIST_MAX_NOTES) return { notes, result: 'full' };
  return { notes: [{ id, text: clean, createdAt: now.toISOString() }, ...notes], result: 'added' };
}

export function removeWishlistNote(notes: WishlistNote[], id: string): WishlistNote[] {
  return notes.filter((n) => n.id !== id);
}

export function wishlistNotes(db: Store, user: string) {
  if (!user) throw new Error('Missing owner');
  const key = 'chit.wishlist.1.' + JSON.stringify([user]);
  async function list(): Promise<WishlistNote[]> {
    const parsed: unknown = JSON.parse((await db.getItem(key)) ?? '[]');
    if (!Array.isArray(parsed) || !parsed.every(valid)) throw new Error('Invalid notes');
    return parsed;
  }
  return {
    list,
    async add(text: string, id: string, now = new Date()) {
      const next = addWishlistNote(await list(), text, id, now);
      if (next.result === 'added') await db.setItem(key, JSON.stringify(next.notes));
      return next;
    },
    async remove(id: string) {
      const next = removeWishlistNote(await list(), id);
      await db.setItem(key, JSON.stringify(next));
      return next;
    },
  };
}
