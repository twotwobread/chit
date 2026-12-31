import assert from 'node:assert/strict';
import test from 'node:test';
import {
  resemblesReceiptPlace,
  bookmarkExpensePlace,
  receiptPlaceQuery,
  receiptPlaceActions,
  usesTripExpenseEndpoint,
} from './expense-place';

test('suggests by normalized name or address and ignores absent values', () => {
  const place = { name: '카페 서울', address: '중구 12' };
  assert.ok(resemblesReceiptPlace(place, '카페서울', ''));
  assert.ok(resemblesReceiptPlace(place, '가게', '중구12'));
  assert.equal(resemblesReceiptPlace(place, '', ''), false);
  assert.equal(resemblesReceiptPlace(place, '부산', '중구 123'), false);
});

test('explicit bookmark action links the nested trip place, independent of bookmark ID', async () => {
  const place = { id: 'place' };
  assert.equal(
    await bookmarkExpensePlace('trip', 'google', async (trip, request) => {
      assert.equal(trip, 'trip');
      assert.deepEqual(request, { googlePlaceId: 'google' });
      return { bookmark: { id: 'bookmark', place } };
    }),
    place,
  );
});

test('receipt search uses enough text and fits the provider query limit in Unicode characters', () => {
  assert.equal(receiptPlaceQuery(' 김 ', ''), '');
  assert.equal(receiptPlaceQuery(' 해피 ', ' 서울 '), '해피 서울');
  assert.equal([...receiptPlaceQuery('🍒'.repeat(130), '')].length, 120);
});

test('today uses day expense for linked places and trip expense for a title-only entry', () => {
  assert.equal(usesTripExpenseEndpoint('today', null, 'place'), false);
  assert.equal(usesTripExpenseEndpoint('today', 'schedule', null), false);
  assert.equal(usesTripExpenseEndpoint('today', null, null), true);
  assert.equal(usesTripExpenseEndpoint('settlement', null, 'place'), true);
});

test('preparing receipt actions makes no request, searching makes no bookmark, and confirmation uses the chosen ID', async () => {
  const calls: string[] = [];
  const actions = receiptPlaceActions('trip', 'day', '가게', '서울', {
    search: async (trip, day, query) => {
      calls.push([trip, day, query].join('/'));
      return { results: [] };
    },
    bookmark: async (_trip, request) => {
      calls.push(request.googlePlaceId);
      return { bookmark: { place: { id: 'linked' } } };
    },
  });
  assert.deepEqual(calls, []);
  await actions.search();
  assert.deepEqual(calls, ['trip/day/가게 서울']);
  assert.deepEqual(await actions.bookmark('chosen'), { id: 'linked' });
  assert.deepEqual(calls, ['trip/day/가게 서울', 'chosen']);
});
