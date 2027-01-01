import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { addWishlistNote, removeWishlistNote, wishlistImportValue, wishlistNotes } from './wishlist-notes.ts';

const now = new Date('2027-01-01T00:00:00Z');
function memory() {
  const m = new Map<string, string>();
  return {
    m,
    getItem: async (k: string) => m.get(k) ?? null,
    setItem: async (k: string, v: string) => void m.set(k, v),
  };
}

describe('wishlist notes', () => {
  it('adds trimmed text and rejects empty or duplicate notes', () => {
    const a = addWishlistNote([], '  교토  말차 카페 ', 'a', now);
    assert.equal(a.result, 'added');
    assert.equal(a.notes[0].text, '교토 말차 카페');
    assert.equal(addWishlistNote(a.notes, '   ', 'b', now).result, 'empty');
    const dup = addWishlistNote(a.notes, '교토 말차  카페', 'b', now);
    assert.equal(dup.result, 'duplicate');
    assert.equal(dup.notes.length, 1);
    assert.equal(
      addWishlistNote(
        addWishlistNote([], '카페 https://naver.me/example', 'a', now).notes,
        '다른 이름 https://naver.me/example',
        'b',
        now,
      ).result,
      'duplicate',
    );
    const l = addWishlistNote([], 'https://maps.app.goo.gl/x/', 'l', now).notes;
    assert.equal(addWishlistNote(l, 'https://maps.app.goo.gl/X', 'm', now).result, 'added');
  });
  it('removes by id', () => {
    const { notes } = addWishlistNote([], 'a', '1', now);
    assert.deepEqual(removeWishlistNote(notes, '1'), []);
  });
  it('prefills link for import, otherwise text for search', () => {
    assert.deepEqual(wishlistImportValue({ id: '1', text: '여기 https://maps.app.goo.gl/abc 가보기', createdAt: '' }), {
      kind: 'link',
      value: 'https://maps.app.goo.gl/abc',
    });
    assert.deepEqual(wishlistImportValue({ id: '1', text: '오사카 라멘', createdAt: '' }), {
      kind: 'text',
      value: '오사카 라멘',
    });
  });
  it('scopes storage per account and preserves corrupt data', async () => {
    const db = memory();
    await wishlistNotes(db, 'u1').add('라멘', 'x', now);
    assert.equal((await wishlistNotes(db, 'u1').list()).length, 1);
    assert.equal((await wishlistNotes(db, 'u2').list()).length, 0);
    for (const k of db.m.keys()) db.m.set(k, '{bad');
    await assert.rejects(wishlistNotes(db, 'u1').add('추가', 'n', now));
    assert.equal([...db.m.values()][0], '{bad');
    assert.throws(() => wishlistNotes(db, ''));
  });
});
