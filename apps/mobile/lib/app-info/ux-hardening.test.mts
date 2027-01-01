import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('small tab labels use readable tokens while retaining selected state and touch size', () => {
  const source = read('../design/components/tab-button.tsx');
  assert.doesNotMatch(source, /textFaint|font\.size\.micro/);
  assert.match(source, /fontSize=\{theme\.font\.size\.caption\}/);
  assert.match(source, /selected=\{selected\}/);
  assert.match(source, /minHeight=\{theme\.layout\.tapMin\}/);
});

test('transfer rows announce direction once and reserve a full-width line for the amount', () => {
  const source = read('../trip-ui/TransferRow.tsx');
  assert.match(
    source,
    /accessible\s+accessibilityLabel=\{`\$\{fromName\}님이 \$\{toName\}님에게 \$\{amountLabel\} 보내요\.`\}/,
  );
  assert.match(source, /accessibilityElementsHidden/);
  assert.match(source, /importantForAccessibility="no-hide-descendants"/);
  assert.doesNotMatch(source, /maxWidth: 88/);
  assert.match(source, /amount: \{[^}]*width: '100%'/);
  assert.match(source, /amountText: \{[^}]*flexShrink: 1/);
  assert.match(source, /<AmountText[^>]*style=\{styles\.amountText\}/);
});

test('notification screen wires controller recovery and explicit unread/busy semantics', () => {
  const source = read('../../app/notifications.tsx');
  assert.match(source, /useSyncExternalStore\(controller\.subscribe, controller\.getSnapshot/);
  assert.match(source, /return controller\.cancelLoads/);
  assert.match(source, /loadMoreError=\{state\.loadMoreError\}/);
  assert.match(source, /state\.refreshError/);
  assert.match(source, /읽지 않은 알림/);
  assert.match(source, /const busy = pendingReadIds\.includes\(row\.id\)/);
  assert.match(source, /accessibilityState=\{\{ busy, disabled \}\}/);
  assert.match(source, /failedReadIds\.includes\(row\.id\)/);
  assert.match(source, /accessibilityHint=\{retryHint\}/);
  assert.match(source, /<Text[^>]*>[\s\n]*\{retryHint\}/);
  assert.match(source, /controller\.open\(row\)/);
});

test('settlement places existing per-currency transfer results and sharing before explanatory balances', () => {
  const source = read('../../app/trips/[tripId]/(tabs)/settle.tsx');
  // v3: per-currency basis/receipts/people/transfers render before the share action.
  const results = source.indexOf('<SettlementCurrencySection');
  const action = source.indexOf('<SettlementRequestButton');
  assert.ok(results > 0 && results < action);
  assert.match(source, /key={section.currency}/);
  assert.match(source, /receipt\.currencyNotice/);
  assert.match(source, /createSettlementShareAction/);
  assert.match(source, /confirmLoading=\{sharing\}/);
  assert.match(source, /Share\.dismissedAction/);
  assert.match(source, /outcome === 'failed'/);
  assert.match(source, /정산 내역 공유/);
});
