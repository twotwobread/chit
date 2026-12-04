import assert from 'node:assert/strict';
import test from 'node:test';
import { createSettlementShareAction } from './settlement-share';

test('Given an in-flight share, When tapped twice, Then open only one share workflow', async () => {
  let finish!: () => void;
  let calls = 0;
  const action = createSettlementShareAction({
    kakao: () => {
      calls++;
      return new Promise<void>((resolve) => {
        finish = resolve;
      });
    },
    system: async () => 'opened',
  });
  const first = action('message');
  assert.equal(await action('message'), 'busy');
  assert.equal(calls, 1);
  finish();
  assert.equal(await first, 'opened');
});

test('Given Kakao failure, When system sharing is dismissed, Then cancellation is not an error', async () => {
  const action = createSettlementShareAction({
    kakao: async () => {
      throw Error('unavailable');
    },
    system: async () => 'dismissed',
  });
  assert.equal(await action('message'), 'dismissed');
});

test('Given both providers fail, When sharing retries, Then expose failure and release the lock', async () => {
  let fail = true;
  const action = createSettlementShareAction({
    kakao: async () => {
      throw Error('unavailable');
    },
    system: async () => {
      if (fail) throw Error('native error');
      return 'opened';
    },
  });
  assert.equal(await action('message'), 'failed');
  fail = false;
  assert.equal(await action('message'), 'opened');
});
