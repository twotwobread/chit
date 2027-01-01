import assert from 'node:assert/strict';
import test from 'node:test';

import { buildTodayDirectionsJumpRows } from './today-directions-jump';

const place = (name: string, coords: boolean) => ({
  name,
  address: `${name} 주소`,
  placeType: 'food',
  routablePlace: coords ? { latitude: 35.1, longitude: 129.1 } : null,
});

const item = (id: string, order: number, extra: Record<string, unknown> = {}) => ({
  id,
  itemOrder: order,
  arrivedAt: null,
  skippedAt: null,
  startTime: null,
  place: place(`장소${order}`, true),
  ...extra,
});

test('lists only pending places and reuses the navigate action shape', () => {
  const rows = buildTodayDirectionsJumpRows({
    scheduleItems: [
      item('a', 1, { arrivedAt: '2027-01-01T01:00:00Z' }),
      item('b', 2, { skippedAt: '2027-01-01T02:00:00Z' }),
      item('c', 3),
      item('d', 4, { place: place('주소만', false) }),
    ] as never,
    provider: 'google' as never,
    travelMode: 'walking' as never,
  });

  assert.deepEqual(
    rows.map((row) => row.itemId),
    ['c', 'd'],
  );
  assert.equal(rows[0].action?.kind, 'navigate');
  assert.equal(rows[0].action?.destination.latitude, 35.1);
  assert.equal(rows[0].accessibilityLabel, '장소3 길찾기 열기');
  assert.equal(rows[1].action, null);
  assert.equal(rows[1].helper, '정확한 위치가 없어 길찾기를 열 수 없어요.');
});

test('returns empty rows when nothing is pending', () => {
  assert.deepEqual(
    buildTodayDirectionsJumpRows({ scheduleItems: [], provider: 'google' as never, travelMode: 'walking' as never }),
    [],
  );
});
