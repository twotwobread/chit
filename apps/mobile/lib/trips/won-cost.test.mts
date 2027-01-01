import test from 'node:test';
import assert from 'node:assert/strict';
import { quoteWon, rateKey, readRates } from './won-cost';
const cash = [
  { foreign: '10000', won: '480000' },
  { foreign: '5000', won: '245000' },
];
const plan = { cash, fund: [], card: [], rate: '47.5' };
test('wallet weighted mean uses the full ratio, charge wins and other wallets use fallback', () => {
  assert.deepEqual(quoteWon('TWD', '3000', 'cash', plan, ''), { won: 145000, basis: 'pool' });
  assert.deepEqual(quoteWon('TWD', '3000', 'fund', plan, ''), { won: 142500, basis: 'rate' });
  assert.deepEqual(quoteWon('TWD', '3419', 'card', plan, '165583'), { won: 165583, basis: 'charge' });
  assert.equal(quoteWon('TWD', '3419', 'card', plan, '0'), null);
});
test('rate decimal precision, rounding, and invalid inputs', () => {
  assert.equal(quoteWon('JPY', '100', 'fund', { ...plan, rate: '9.215' }, '')?.won, 922);
  assert.equal(quoteWon('VND', '100000', 'card', { ...plan, rate: '0.0556' }, '')?.won, 5560);
  assert.equal(quoteWon('USD', '0.01', 'fund', { ...plan, rate: '1250' }, '')?.won, 13);
  for (const bad of ['0', '1,5', '-1', '1.234', '', '99999999999999999'])
    assert.equal(quoteWon('USD', bad, 'cash', plan, ''), null);
  assert.equal(quoteWon('USD', '10', 'cash', { ...plan, cash: [{ foreign: '0', won: '500' }] }, ''), null);
  assert.equal(quoteWon('USD', '10', 'fund', { ...plan, rate: '' }, ''), null);
});
test('private rates are account, trip and currency scoped, damaged data is rejected', () => {
  assert.equal(new Set([rateKey('a', 'b', 'TWD'), rateKey('b', 'a', 'TWD'), rateKey('a', 'b', 'JPY')]).size, 3);
  assert.deepEqual(readRates(JSON.stringify(plan), 'TWD'), plan);
  for (const bad of ['{', 'null', '{}', JSON.stringify({ ...plan, rate: '-1' })])
    assert.throws(() => readRates(bad, 'TWD'));
});
