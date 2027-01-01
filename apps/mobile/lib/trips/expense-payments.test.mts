import test from 'node:test';
import assert from 'node:assert/strict';
import { parsePayments, restorePayments } from './expense-payments';

test('복합 결제 원본을 입력값으로 복원하고 검산한다', () => {
  const received = [
    { participantId: 'a', displayName: 'A', amountMinor: 6000, walletSource: 'personal', paymentMethod: 'cash' },
    { participantId: 'b', displayName: 'B', amountMinor: 4000, paymentMethod: 'card' },
  ];
  const rows = restorePayments(received, 'USD');
  assert.equal(rows[0].amountInput, '60.00');
  const payments = parsePayments(rows, 'USD', 10000);
  assert.equal(payments?.[0].amountMinor, 6000);
  assert.equal(payments?.[0].walletSource, 'personal');
  assert.ok(!('displayName' in payments[0]));
  assert.throws(() => parsePayments(rows, 'USD', 10001));
  assert.throws(() => parsePayments([{ ...rows[0], walletSource: 'fund' }, rows[1]], 'USD', 10000));
  assert.equal(parsePayments([], 'USD', 10000), undefined);
});
