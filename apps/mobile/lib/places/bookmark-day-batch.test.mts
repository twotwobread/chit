import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import type { TripPlaceBookmark } from '@i-um/api-contract';

import {
  batchAddFailureMessage,
  batchAddResultMessage,
  planBookmarkDayBatch,
  runBookmarkDayBatch,
  toggleBatchSelection,
  type BatchAppendItem,
} from './bookmark-day-batch';

function mark(id: string, googlePlaceId: string | null, name = id): TripPlaceBookmark {
  return {
    id,
    tripId: 'trip-1',
    category: 'sights',
    createdAt: '2026-07-12T00:00:00Z',
    updatedAt: '2026-07-12T00:00:00Z',
    place: {
      id: `place-${id}`,
      name,
      placeType: 'sights',
      address: `${name} 주소`,
      routablePlace: googlePlaceId ? { provider: 'google', googlePlaceId, latitude: 34.6, longitude: 135.5 } : null,
    },
  } as TripPlaceBookmark;
}

const marks = [
  mark('b1', 'g1', '오사카성'),
  mark('b2', 'g2', '도톤보리'),
  mark('b3', null, '메모만'),
  mark('b4', 'g1', '오사카성 별칭'),
  mark('b5', 'g5', '우메다'),
];

describe('toggleBatchSelection', () => {
  it('keeps the order in which bookmarks were picked and removes on second tap', () => {
    assert.deepEqual(toggleBatchSelection([], 'b2'), ['b2']);
    assert.deepEqual(toggleBatchSelection(['b2'], 'b1'), ['b2', 'b1']);
    assert.deepEqual(toggleBatchSelection(['b2', 'b1'], 'b2'), ['b1']);
  });
});

describe('planBookmarkDayBatch', () => {
  it('appends only explicitly selected routable bookmarks in selection order', () => {
    const plan = planBookmarkDayBatch(marks, ['b5', 'b1'], []);
    assert.deepEqual(
      plan.toAdd.map((i) => i.googlePlaceId),
      ['g5', 'g1'],
    );
    assert.deepEqual(plan.toAdd[0], { bookmarkId: 'b5', googlePlaceId: 'g5', title: '우메다' });
    assert.deepEqual(plan.skipped, []);
  });

  it('skips places already on the target day and duplicate places in the selection', () => {
    const plan = planBookmarkDayBatch(marks, ['b1', 'b2', 'b4', 'b3', 'missing'], ['g2']);
    assert.deepEqual(
      plan.toAdd.map((i) => i.bookmarkId),
      ['b1'],
    );
    assert.deepEqual(plan.skipped, [
      { bookmarkId: 'b2', name: '도톤보리', reason: 'on-day' },
      { bookmarkId: 'b4', name: '오사카성 별칭', reason: 'duplicate' },
      { bookmarkId: 'b3', name: '메모만', reason: 'no-place' },
    ]);
  });

  it('trims titles and clamps them to the contract limit', () => {
    const plan = planBookmarkDayBatch([mark('x', 'gx', `  ${'가'.repeat(130)}  `)], ['x'], []);
    assert.equal(plan.toAdd[0].title.length, 120);
    const blank = planBookmarkDayBatch([mark('y', 'gy', '   ')], ['y'], []);
    assert.equal(blank.toAdd[0].title, '가고 싶은 곳');
  });
});

describe('runBookmarkDayBatch', () => {
  const items: BatchAppendItem[] = [
    { bookmarkId: 'b1', googlePlaceId: 'g1', title: 'A' },
    { bookmarkId: 'b2', googlePlaceId: 'g2', title: 'B' },
    { bookmarkId: 'b5', googlePlaceId: 'g5', title: 'C' },
  ];

  it('appends sequentially, one request at a time, in order', async () => {
    const calls: string[] = [];
    let inFlight = 0;
    const result = await runBookmarkDayBatch(items, {
      append: async (item) => {
        inFlight++;
        assert.equal(inFlight, 1);
        calls.push(item.googlePlaceId);
        await Promise.resolve();
        inFlight--;
      },
    });
    assert.deepEqual(calls, ['g1', 'g2', 'g5']);
    assert.deepEqual(result, { added: ['b1', 'b2', 'b5'], alreadyOnDay: [], failed: null, remaining: [] });
  });

  it('stops at the first failure so the remaining order is preserved for retry', async () => {
    const error = new Error('network');
    const calls: string[] = [];
    const result = await runBookmarkDayBatch(items, {
      append: async (item) => {
        calls.push(item.googlePlaceId);
        if (item.googlePlaceId === 'g2') throw error;
      },
    });
    assert.deepEqual(calls, ['g1', 'g2']);
    assert.deepEqual(result.added, ['b1']);
    assert.deepEqual(result.failed, { bookmarkId: 'b2', error });
    assert.deepEqual(
      result.remaining.map((i) => i.bookmarkId),
      ['b2', 'b5'],
    );
  });

  it('treats a server duplicate-confirmation conflict as already on the day and continues', async () => {
    const result = await runBookmarkDayBatch(items, {
      append: async (item) => {
        if (item.googlePlaceId === 'g2') throw Object.assign(new Error('dup'), { duplicate: true });
      },
      isDuplicate: (e) => (e as { duplicate?: boolean }).duplicate === true,
    });
    assert.deepEqual(result, { added: ['b1', 'b5'], alreadyOnDay: ['b2'], failed: null, remaining: [] });
  });

  it('stops quietly when the screen is no longer active', async () => {
    let active = true;
    const result = await runBookmarkDayBatch(items, {
      append: async () => {
        active = false;
      },
      isActive: () => active,
    });
    assert.deepEqual(result.added, ['b1']);
    assert.equal(result.failed, null);
    assert.deepEqual(
      result.remaining.map((i) => i.bookmarkId),
      ['b2', 'b5'],
    );
  });

  it('retry after partial failure does not re-add places that reached the day', async () => {
    const onDay = new Set<string>();
    let fail = true;
    const append = async (item: BatchAppendItem) => {
      if (item.googlePlaceId === 'g5' && fail) throw new Error('timeout');
      onDay.add(item.googlePlaceId);
    };
    const selection = ['b1', 'b2', 'b5'];
    const first = await runBookmarkDayBatch(planBookmarkDayBatch(marks, selection, [...onDay]).toAdd, { append });
    assert.deepEqual(first.added, ['b1', 'b2']);
    fail = false;
    const retryPlan = planBookmarkDayBatch(marks, selection, [...onDay]);
    assert.deepEqual(
      retryPlan.toAdd.map((i) => i.bookmarkId),
      ['b5'],
    );
    const second = await runBookmarkDayBatch(retryPlan.toAdd, { append });
    assert.deepEqual(second.added, ['b5']);
  });
});

describe('messages', () => {
  it('summarises the outcome in Korean', () => {
    assert.equal(
      batchAddResultMessage('7월 12일', { added: ['a', 'b'], alreadyOnDay: ['c'], failed: null, remaining: [] }),
      '7월 12일 일정 끝에 2곳을 추가했어요. 이미 있던 1곳은 건너뛰었어요.',
    );
    assert.equal(
      batchAddResultMessage('7월 12일', { added: [], alreadyOnDay: ['c'], failed: null, remaining: [] }),
      '선택한 곳이 모두 7월 12일 일정에 이미 있어요.',
    );
    assert.equal(
      batchAddResultMessage('7월 12일', {
        added: ['a'],
        alreadyOnDay: [],
        failed: { bookmarkId: 'b', error: new Error() },
        remaining: [{ bookmarkId: 'b', googlePlaceId: 'g', title: 'B' }],
      }),
      '1곳을 추가했고 1곳은 추가하지 못했어요. 다시 시도하면 남은 곳만 이어서 추가해요.',
    );
  });

  it('maps failure statuses to safe Korean copy', () => {
    assert.equal(batchAddFailureMessage(429), '장소 정보 요청이 많아요. 잠시 후 다시 시도해주세요.');
    assert.equal(batchAddFailureMessage(404), '여행 일정을 찾지 못했어요. 화면을 새로고침해주세요.');
    assert.equal(batchAddFailureMessage(undefined), '연결이 불안정해요. 다시 시도해주세요.');
  });
});
