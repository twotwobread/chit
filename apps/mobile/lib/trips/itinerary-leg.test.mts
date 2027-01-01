import assert from 'node:assert/strict';
import test from 'node:test';
import { buildDayLegs, buildLeg, createLegLoader, LEG_TTL_MS } from './itinerary-leg';

const row = (id: string, latitude = 37) => ({ id, latitude, longitude: 127, googlePlaceId: id });
test('display order, mode and endpoints determine the leg', () => {
  const leg = buildLeg('trip', 'day', 'driving', row('a'), row('b'))!;
  assert.equal(leg.request.originScheduleItemId, 'a');
  assert.equal(leg.destinationId, 'b');
  assert.equal(leg.request.mode, 'driving');
  assert.notEqual(leg.key, buildLeg('trip', 'day', 'driving', row('b'), row('a'))?.key);
  assert.equal(buildLeg('trip', 'day', 'driving', row('a'), row('b', NaN)), null);
});
test('loader shares pending results, limits concurrency and expires cached results', async () => {
  let now = 0,
    active = 0,
    peak = 0,
    calls = 0;
  const loader = createLegLoader(() => now);
  const fetch = async () => {
    calls++;
    peak = Math.max(peak, ++active);
    await new Promise((resolve) => setTimeout(resolve, 2));
    active--;
    return 'summary';
  };
  await Promise.all(['a', 'a', 'b', 'c', 'd'].map((key) => loader(key, fetch)));
  assert.equal(peak, 2);
  assert.equal(calls, 4);
  await loader('a', fetch);
  assert.equal(calls, 4);
  now += LEG_TTL_MS;
  await loader('a', fetch);
  assert.equal(calls, 5);
});

test('provider errors show fallback and recover after the shorter failure TTL', async () => {
  let now = 0;
  const load = createLegLoader(() => now);
  const fail = async () => {
    throw new Error('provider unavailable');
  };
  assert.equal(await load('a', fail), '이동 정보를 계산할 수 없어요');
  assert.equal(await load('a', async () => 'retry'), '이동 정보를 계산할 수 없어요');
  now = 30_000;
  assert.equal(await load('a', async () => 'retry'), 'retry');
});

test('only neighboring display slots produce legs, including after reorder', () => {
  const build = (rows: ReturnType<typeof row>[]) =>
    buildDayLegs('trip', 'day', 'transit', rows).map(({ from, leg }) => [from, leg?.destinationId]);
  assert.deepEqual(build([]), []);
  assert.deepEqual(build([row('a')]), []);
  assert.deepEqual(build([row('c'), row('a'), row('b')]), [
    ['c', 'a'],
    ['a', 'b'],
  ]);
  assert.deepEqual(build([row('a'), row('b', NaN), row('c')]), [
    ['a', undefined],
    ['b', undefined],
  ]);
});
