import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import type { MeetingMember } from '@i-um/api-contract';

import {
  failOutingSelection,
  outingSelectionRows,
  outingSelectionSubmitIds,
  resolveOutingSelection,
  startOutingSelection,
  toggleOutingSelection,
} from './outing-selection';

const member = (id: string, userId: string, role: MeetingMember['role'] = 'member'): MeetingMember => ({
  id,
  meetingId: 'meeting-1',
  userId,
  role,
  displayName: id,
  joinedAt: `2026-01-0${id.length}T00:00:00Z`,
});
const members = [member('m-owner', 'u-owner', 'owner'), member('m-me', 'u-me'), member('m-other', 'u-other')];

describe('outing attendee selection', () => {
  it('starts loading and defaults to every member once loaded', () => {
    const loading = startOutingSelection('meeting-1', null);
    assert.equal(loading.status, 'loading');
    assert.equal(outingSelectionSubmitIds(loading), null);
    const ready = resolveOutingSelection(loading, loading.requestId, 'meeting-1', members, 'u-me');
    assert.equal(ready.status, 'ready');
    assert.deepEqual(outingSelectionSubmitIds(ready), ['m-owner', 'm-me', 'm-other']);
  });

  it('toggles other members but never the signed-in user', () => {
    const loading = startOutingSelection('meeting-1', null);
    let state = resolveOutingSelection(loading, loading.requestId, 'meeting-1', members, 'u-me');
    state = toggleOutingSelection(state, 'm-other');
    assert.deepEqual(outingSelectionSubmitIds(state), ['m-owner', 'm-me']);
    state = toggleOutingSelection(state, 'm-me');
    assert.deepEqual(outingSelectionSubmitIds(state), ['m-owner', 'm-me']);
    state = toggleOutingSelection(state, 'm-other');
    assert.deepEqual(outingSelectionSubmitIds(state), ['m-owner', 'm-me', 'm-other']);
    const self = outingSelectionRows(state).find((row) => row.memberId === 'm-me');
    assert.equal(self?.disabled, true);
    assert.equal(self?.selected, true);
  });

  it('ignores stale responses from an earlier request or another meeting', () => {
    const first = startOutingSelection('meeting-1', null);
    const second = startOutingSelection('meeting-2', first);
    assert.equal(resolveOutingSelection(second, first.requestId, 'meeting-1', members, 'u-me'), second);
    assert.equal(resolveOutingSelection(second, second.requestId, 'meeting-1', members, 'u-me'), second);
    assert.equal(failOutingSelection(second, first.requestId), second);
  });

  it('blocks submission on load errors, empty meetings, or missing signed-in membership', () => {
    const loading = startOutingSelection('meeting-1', null);
    const failed = failOutingSelection(loading, loading.requestId);
    assert.equal(failed.status, 'error');
    assert.equal(outingSelectionSubmitIds(failed), null);
    for (const [list, userId] of [
      [[], 'u-me'],
      [members, null],
      [members, 'u-stranger'],
    ] as const) {
      const state = resolveOutingSelection(loading, loading.requestId, 'meeting-1', list, userId);
      assert.equal(state.status, 'error');
      assert.equal(outingSelectionSubmitIds(state), null);
    }
  });

  it('retrying issues a fresh request id', () => {
    const loading = startOutingSelection('meeting-1', null);
    const failed = failOutingSelection(loading, loading.requestId);
    const retry = startOutingSelection('meeting-1', failed);
    assert.notEqual(retry.requestId, loading.requestId);
    assert.equal(resolveOutingSelection(retry, loading.requestId, 'meeting-1', members, 'u-me'), retry);
  });
});
