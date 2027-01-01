import test from 'node:test';
import assert from 'node:assert/strict';
import { ReceiptPhotoAnalysisError, receiptPhotoInbox } from './receipt-photo-inbox';
import { receiptInbox } from './receipt-inbox';

function memoryStore() {
  const rows = new Map<string, string>();
  return {
    rows,
    getItem: async (k: string) => rows.get(k) ?? null,
    setItem: async (k: string, v: string) => {
      rows.set(k, v);
    },
  };
}

function memoryFiles() {
  const kept = new Set<string>();
  const discarded: string[] = [];
  return {
    kept,
    discarded,
    keep: async (source: string, id: string) => {
      const uri = `file:///doc/receipt-photos/${id}.jpg`;
      kept.add(uri);
      return uri;
    },
    discard: async (uri: string) => {
      kept.delete(uri);
      discarded.push(uri);
    },
  };
}

let seq = 0;
const ids = () => `p${++seq}`;
const draft = (id = 'd1') => ({
  tripId: 't',
  id,
  expiresAt: '2030-01-01T00:00:00Z',
  extraction: {
    merchantName: '카페',
    totalAmountMinor: 5000,
    currency: 'KRW',
    expenseDate: '2026-01-01',
    warnings: [],
  },
});

test('captures offline into a private per-user/trip inbox that survives reloads', async () => {
  const db = memoryStore();
  const files = memoryFiles();
  const a = receiptPhotoInbox(db, files, 'a', 't', { newId: ids });
  const [first] = await a.add('file:///cache/1.jpg');
  assert.match(first.uri, /^file:\/\/\/doc\/receipt-photos\//);
  assert.ok(files.kept.has(first.uri), 'photo copied into durable storage');
  assert.deepEqual(files.discarded, ['file:///cache/1.jpg'], 'temporary camera copy cleaned up');
  assert.equal((await receiptPhotoInbox(db, files, 'a', 't').list()).length, 1);
  assert.equal((await receiptPhotoInbox(db, files, 'b', 't').list()).length, 0);
  assert.equal((await receiptPhotoInbox(db, files, 'a', 's').list()).length, 0);
  assert.throws(() => receiptPhotoInbox(db, files, '', 't'));
});

test('same capture added twice is kept once', async () => {
  const db = memoryStore();
  const files = memoryFiles();
  const q = receiptPhotoInbox(db, files, 'a', 't', { newId: ids });
  await Promise.all([q.add('file:///cache/x.jpg'), q.add('file:///cache/x.jpg')]);
  assert.equal((await q.list()).length, 1);
  assert.equal(files.kept.size, 1, 'duplicate copy discarded');
});

test('failed metadata write discards the copy instead of leaking it', async () => {
  const files = memoryFiles();
  const db = { getItem: async () => null, setItem: async () => Promise.reject(new Error('full')) };
  await assert.rejects(receiptPhotoInbox(db, files, 'a', 't', { newId: ids }).add('file:///cache/2.jpg'));
  assert.equal(files.kept.size, 0);
});

test('corrupt data is never overwritten', async () => {
  const files = memoryFiles();
  const db = { getItem: async () => '{', setItem: async () => assert.fail('overwrote') };
  await assert.rejects(receiptPhotoInbox(db, files, 'a', 't', { newId: ids }).add('file:///cache/3.jpg'));
  assert.equal(files.kept.size, 0);
});

test('submit moves analyzed draft into the draft inbox and deletes the photo once', async () => {
  const db = memoryStore();
  const files = memoryFiles();
  const photos = receiptPhotoInbox(db, files, 'a', 't', { newId: ids });
  const drafts = receiptInbox(db, 'a', 't', () => 1);
  const [photo] = await photos.add('file:///cache/4.jpg');
  let calls = 0;
  const analyze = async () => {
    calls += 1;
    await new Promise((r) => setTimeout(r, 5));
    return draft();
  };
  const results = await Promise.all([
    photos.submit(photo.id, analyze, drafts),
    photos.submit(photo.id, analyze, drafts),
  ]);
  assert.equal(calls, 1, 'double tap does not upload twice');
  assert.deepEqual(results.map((r) => r.status).sort(), ['busy', 'submitted']);
  assert.equal((await drafts.list()).length, 1);
  assert.deepEqual(await photos.list(), []);
  assert.ok(!files.kept.has(photo.uri), 'photo file deleted after hand-off');
  assert.deepEqual((await photos.submit(photo.id, analyze, drafts)).status, 'missing');
});

test('analysis failure keeps the photo with a reason and retry works', async () => {
  const db = memoryStore();
  const files = memoryFiles();
  const photos = receiptPhotoInbox(db, files, 'a', 't', { newId: ids });
  const drafts = receiptInbox(db, 'a', 't', () => 1);
  const [photo] = await photos.add('file:///cache/5.jpg');
  const offline = await photos.submit(photo.id, () => Promise.reject(new TypeError('Network request failed')), drafts);
  assert.equal(offline.status, 'failed');
  let [kept] = await photos.list();
  assert.equal(kept.failure, 'network');
  assert.ok(files.kept.has(kept.uri));
  await photos.submit(photo.id, () => Promise.reject(new ReceiptPhotoAnalysisError('unsupported-language')), drafts);
  [kept] = await photos.list();
  assert.equal(kept.failure, 'unsupported-language');
  assert.equal((await photos.submit(photo.id, async () => draft(), drafts)).status, 'submitted');
  assert.deepEqual(await photos.list(), []);
});

test('interrupted hand-off is recovered without re-uploading', async () => {
  const db = memoryStore();
  const files = memoryFiles();
  const photos = receiptPhotoInbox(db, files, 'a', 't', { newId: ids });
  const [photo] = await photos.add('file:///cache/6.jpg');
  const broken = { add: async () => Promise.reject(new Error('crash')) };
  const result = await photos.submit(photo.id, async () => draft('d9'), broken);
  assert.equal(result.status, 'failed');
  const [pendingPhoto] = await photos.list();
  assert.equal(pendingPhoto.draft?.id, 'd9', 'analyzed draft retained with the photo');
  const drafts = receiptInbox(db, 'a', 't', () => 1);
  const again = await photos.submit(photo.id, () => assert.fail('must not re-upload'), drafts);
  assert.equal(again.status, 'submitted');
  assert.deepEqual(
    (await drafts.list()).map((d) => d.id),
    ['d9'],
  );
  assert.deepEqual(await photos.list(), []);
});

test('expired retained draft falls back to re-analysis instead of losing the photo', async () => {
  const db = memoryStore();
  const files = memoryFiles();
  const photos = receiptPhotoInbox(db, files, 'a', 't', { newId: ids });
  const [photo] = await photos.add('file:///cache/7.jpg');
  await photos.submit(photo.id, async () => draft('old'), { add: async () => Promise.reject(new Error('crash')) });
  const clock = () => Date.parse('2031-01-01T00:00:00Z');
  const later = receiptInbox(db, 'a', 't', clock);
  let calls = 0;
  const result = await receiptPhotoInbox(db, files, 'a', 't', { now: clock }).submit(
    photo.id,
    async () => {
      calls += 1;
      return { ...draft('new'), expiresAt: '2032-01-01T00:00:00Z' };
    },
    later,
  );
  assert.equal(result.status, 'submitted');
  assert.equal(calls, 1);
  assert.deepEqual(
    (await later.list()).map((d) => d.id),
    ['new'],
  );
});

test('remove deletes metadata then the file', async () => {
  const db = memoryStore();
  const files = memoryFiles();
  const photos = receiptPhotoInbox(db, files, 'a', 't', { newId: ids });
  const [photo] = await photos.add('file:///cache/8.jpg');
  assert.deepEqual(await photos.remove(photo.id), []);
  assert.ok(!files.kept.has(photo.uri));
  const failing = receiptPhotoInbox(db, { ...files, discard: async () => Promise.reject(new Error('io')) }, 'a', 't', {
    newId: ids,
  });
  const [other] = await failing.add('file:///cache/9.jpg');
  assert.deepEqual(await failing.remove(other.id), [], 'file cleanup failure does not resurrect the row');
});

test('failure copy tells the user whether retrying helps', async () => {
  const { receiptPhotoFailureCopy } = await import('./receipt-photo-inbox');
  assert.match(receiptPhotoFailureCopy('network'), /연결되면 다시 분석/);
  assert.match(receiptPhotoFailureCopy('unsupported-language'), /직접 입력/);
  assert.match(receiptPhotoFailureCopy('storage'), /다시 분석/);
  assert.equal(receiptPhotoFailureCopy(undefined), '');
});

test('reopens the exact submitted OCR after a lost response and removes it after recovery', async () => {
  const db = memoryStore();
  const files = memoryFiles();
  const open = () => receiptPhotoInbox(db, files, 'a', 't', { newId: ids });
  const [photo] = await open().add('file:///cache/replay.jpg');
  const drafts = receiptInbox(db, 'a', 't', () => 1);
  const original = [{ role: 'single' as const, text: '합계 1,000원' }];
  await open().submit(
    photo.id,
    async (_, saveParts) => {
      await saveParts(original);
      throw new Error('response lost');
    },
    drafts,
  );
  const result = await open().submit(
    photo.id,
    async (saved) => {
      assert.deepEqual(saved.submittedParts, original);
      return draft();
    },
    drafts,
  );
  assert.equal(result.status, 'submitted');
  assert.deepEqual(await open().list(), []);
});
