import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { allocateMixedSplit } from './mixed-split';

const sum = (rows: { amountMinor: number }[]) => rows.reduce((acc, row) => acc + row.amountMinor, 0);

describe('allocateMixedSplit', () => {
  it('converts personal + equal remaining shares proportionally in one step', () => {
    const result = allocateMixedSplit(165583, 3419, [
      { participantId: 'p1', personalMinor: 233 },
      { participantId: 'p2', personalMinor: 824 },
      { participantId: 'p3', personalMinor: 439 },
      { participantId: 'p4', personalMinor: 918 },
    ]);
    // weights (personal*4 + remaining 1005): 1937, 4301, 2761, 4677 over 13676
    // floors 23452, 52074, 33428, 56627 leave 2; largest remainders p3, p2.
    assert.deepEqual(result, [
      { participantId: 'p1', amountMinor: 23452 },
      { participantId: 'p2', amountMinor: 52075 },
      { participantId: 'p3', amountMinor: 33429 },
      { participantId: 'p4', amountMinor: 56627 },
    ]);
    assert.equal(sum(result!), 165583);
  });

  it('splits equally when nobody has personal items, tie broken by id asc, input order kept', () => {
    const result = allocateMixedSplit(100, 30, [
      { participantId: 'c', personalMinor: 0 },
      { participantId: 'a', personalMinor: 0 },
      { participantId: 'b', personalMinor: 0 },
    ]);
    assert.deepEqual(result, [
      { participantId: 'c', amountMinor: 33 },
      { participantId: 'a', amountMinor: 34 },
      { participantId: 'b', amountMinor: 33 },
    ]);
  });

  it('handles personal items consuming the whole source amount', () => {
    const result = allocateMixedSplit(1000, 10, [
      { participantId: 'a', personalMinor: 7 },
      { participantId: 'b', personalMinor: 3 },
    ]);
    assert.deepEqual(result, [
      { participantId: 'a', amountMinor: 700 },
      { participantId: 'b', amountMinor: 300 },
    ]);
  });

  it('allows a zero total', () => {
    assert.deepEqual(allocateMixedSplit(0, 10, [{ participantId: 'a', personalMinor: 4 }]), [
      { participantId: 'a', amountMinor: 0 },
    ]);
  });

  it('stays exact for large safe integers (BigInt math)', () => {
    const total = Number.MAX_SAFE_INTEGER;
    const result = allocateMixedSplit(total, 3, [
      { participantId: 'a', personalMinor: 1 },
      { participantId: 'b', personalMinor: 0 },
    ]);
    assert.ok(result);
    assert.equal(sum(result), total);
    for (const row of result) assert.ok(Number.isSafeInteger(row.amountMinor));
  });

  it('rejects invalid input', () => {
    const one = [{ participantId: 'a', personalMinor: 0 }];
    assert.equal(allocateMixedSplit(100, 10, []), null, 'no people');
    assert.equal(
      allocateMixedSplit(100, 10, [
        { participantId: 'a', personalMinor: 0 },
        { participantId: 'a', personalMinor: 1 },
      ]),
      null,
      'duplicate ids',
    );
    assert.equal(allocateMixedSplit(100, 10, [{ participantId: '', personalMinor: 0 }]), null, 'empty id');
    assert.equal(allocateMixedSplit(-1, 10, one), null, 'negative total');
    assert.equal(allocateMixedSplit(1.5, 10, one), null, 'fractional total');
    assert.equal(allocateMixedSplit(Number.NaN, 10, one), null, 'NaN total');
    assert.equal(allocateMixedSplit(Number.MAX_SAFE_INTEGER + 1, 10, one), null, 'unsafe total');
    assert.equal(allocateMixedSplit(100, 0, one), null, 'zero source');
    assert.equal(allocateMixedSplit(100, -5, one), null, 'negative source');
    assert.equal(allocateMixedSplit(100, Infinity, one), null, 'infinite source');
    assert.equal(allocateMixedSplit(100, 10, [{ participantId: 'a', personalMinor: -1 }]), null, 'negative personal');
    assert.equal(
      allocateMixedSplit(100, 10, [{ participantId: 'a', personalMinor: 0.5 }]),
      null,
      'fractional personal',
    );
    assert.equal(
      allocateMixedSplit(100, 10, [
        { participantId: 'a', personalMinor: 6 },
        { participantId: 'b', personalMinor: 5 },
      ]),
      null,
      'personal exceeds source',
    );
    assert.equal(
      allocateMixedSplit(100, Number.MAX_SAFE_INTEGER, [
        { participantId: 'a', personalMinor: Number.MAX_SAFE_INTEGER },
        { participantId: 'b', personalMinor: Number.MAX_SAFE_INTEGER },
      ]),
      null,
      'personal sum overflow exceeds source',
    );
  });
});
