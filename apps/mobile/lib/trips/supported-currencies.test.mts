import assert from 'node:assert/strict';
import test from 'node:test';
import { formatAmountInput, formatMoney, parseAmountMinor } from './quick-expense';
import { ledgerMoney } from './ledger-money';
import { WALLET_CURRENCY_OPTIONS, walletKeypadKeys } from './wallet-keypad';
import { buildTransaction } from './wallet-ledger';
import { buildCreateOutingEventRequest } from './outing-event';
import { buildCreateEventExpenseRequest } from './event-ledger';

for (const currency of ['THB', 'TWD', 'VND', 'PHP', 'SGD', 'HKD', 'CNY', 'GBP', 'AUD', 'CAD'] as const) {
  test(`${currency} 지출, 지갑, 약속 금액 왕복`, () => {
    const input = currency === 'VND' ? '1234' : '12.34';
    assert.ok(WALLET_CURRENCY_OPTIONS.includes(currency));
    assert.deepEqual(parseAmountMinor(input, currency), { ok: true, amountMinor: 1234 });
    assert.equal(formatAmountInput(1234, currency), input);
    assert.equal(parseAmountMinor('12.345', currency).ok, false);
    assert.equal(parseAmountMinor('12.3', currency).ok, currency !== 'VND');
    assert.equal(walletKeypadKeys(currency).includes('.'), currency !== 'VND');
    const label = currency === 'VND' ? '1,234동' : `${currency} 12.34`;
    assert.equal(formatMoney(1234, currency), label);
    assert.equal(ledgerMoney(1234, currency), label);
    assert.deepEqual(buildTransaction('personalDeposit', input, currency, 'deposit-1'), {
      kind: 'deposit',
      walletSource: 'personal',
      currency,
      amountMinor: 1234,
      requestId: 'deposit-1',
    });
    const event = buildCreateOutingEventRequest({
      title: '식사',
      date: '2026-01-01',
      currency,
      meetingContext: { mode: 'one_off' },
    });
    assert.equal(event.defaultCurrency, currency);
    const request = buildCreateEventExpenseRequest({
      title: '식사',
      expenseDate: '2026-01-01',
      amountText: input,
      currency,
      payerParticipantId: 'p',
      participantIds: ['p'],
    });
    assert.equal(request.amountMinor, 1234);
    assert.equal(request.currency, currency);
  });
}
