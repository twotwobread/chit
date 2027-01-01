import assert from 'node:assert/strict';
import test from 'node:test';
import { buildQuantityPrompt, readQuantityReply } from './item-response';
const items = ['과자', '차'];
test('prompt and reply match item names, not order; exact item set required', () => {
  const prompt = buildQuantityPrompt(items);
  assert.ok(prompt?.includes('과자 = 0'));
  assert.deepEqual(readQuantityReply(items, '차 = 2\n과자 = 1'), ['1', '2']);
  for (const text of [
    '차 = 1',
    '과자 = 2\n차 = -1',
    '과자 = 1\n과자 = 3',
    '과자 = 1\n차 = 2\n물 = 1',
    '과자 = 1\n차 = 1.2',
    '과자 = 1\n차 = 9007199254740992',
  ])
    assert.equal(readQuantityReply(items, text), null);
  for (const list of [['과자', ' 과자 '], [''], ['A=B'], ['A\nB']]) assert.equal(buildQuantityPrompt(list), null);
});
