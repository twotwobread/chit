import assert from 'node:assert/strict';
import test from 'node:test';
import { inboxTab, transferAction } from '../home-ui/transfer-inbox.ts';

test('only confirmed requests move to history, and only the next actor sees an action', () => {
  for (const sending of [true, false]) {
    for (const status of ['pending', 'sent', 'confirmed'] as const) {
      const row = { sending, status };
      assert.equal(inboxTab(row), status === 'confirmed' ? 'done' : sending);
      assert.equal(
        transferAction(row),
        sending && status === 'pending' ? 'sent' : !sending && status === 'sent' ? 'confirmed' : null,
      );
    }
  }
});
