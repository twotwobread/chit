import assert from 'node:assert/strict';
import test from 'node:test';
import { dockHeight, dockBottom, dockClearance } from '../navigation/floating-dock-layout';
import { isEndPull, endPullOffset } from '../home-ui/end-pull';
test('ledger ends above floating capsule for gesture and non-gesture devices', () => {
  for (const inset of [0, 12, 34]) {
    assert.ok(dockBottom(inset) >= inset);
    assert.equal(dockClearance(inset) - dockHeight - dockBottom(inset), 12);
  }
});
test('ignore tap jitter, down and horizontal album swipes; only resist upward drag', () => {
  assert.equal(isEndPull(0, -6), false);
  assert.equal(isEndPull(5, 12), false);
  assert.equal(isEndPull(30, -12), false);
  assert.equal(isEndPull(2, -20), true);
  assert.equal(endPullOffset(60, 500), 0);
  const first = -endPullOffset(-20, 500),
    second = -endPullOffset(-40, 500);
  assert.ok(first > 0 && second > first && second - first < first);
  assert.ok(-endPullOffset(-10000, 500) <= 70);
  assert.equal(endPullOffset(-200, 0), 0);
});
