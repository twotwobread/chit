import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const mobileRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const source = (relativePath: string) => readFileSync(resolve(mobileRoot, relativePath), 'utf8');

const settle = source('app/trips/[tripId]/(tabs)/settle.tsx');
const ledger = source('app/trips/[tripId]/(tabs)/expenses.tsx');
const inbox = source('lib/home-ui/SettlementInbox.tsx');

function styleBlock(text: string, name: string): string {
  const match = text.match(new RegExp(`\\n  ${name}: \\{([\\s\\S]*?)\\n  \\}`));
  assert.ok(match, `expected style ${name}`);
  return match[1];
}

test('02 ledger: total first, flat cards, outer headers, plain 전체 보기 and exclusion icon', () => {
  const dashboard = ledger.slice(ledger.indexOf('const viewModel = buildExpenseDashboardViewModel'));
  const total = dashboard.indexOf('<ExpenseTotalCard');
  const category = dashboard.indexOf('<ExpenseCategorySummaryCard');
  const history = dashboard.indexOf('<ExpenseHistorySection');
  assert.ok(total > 0 && total < category && category < history, 'total → 지출 비중 → 지출 내역');
  assert.match(ledger, /totalHeading: \{ gap: V3_SECTION_GAP \}/);
  assert.match(ledger, /여행에서 쓴 돈 · \{section\.currency\}/);
  assert.match(ledger, /정산에 포함한 금액/);
  assert.match(ledger, /ledgerExcludedCountLabel/);
  assert.match(ledger, /title="지출 비중"/);
  assert.match(ledger, /title="지출 내역"/);
  assert.match(ledger, /전체 보기 ›/);
  assert.doesNotMatch(ledger, /<TextLink/, '전체 보기 is plain text, not an underlined link');
  assert.match(ledger, /buildLedgerBreakdownRows/);
  assert.match(ledger, /<Wallet /, 'exclusion row uses the gold wallet icon');
  assert.match(ledger, /<ClipboardList /, 'included amount uses the mint clipboard icon');
  assert.match(ledger, /label="지출 추가"/);
  assert.match(ledger, /<Plus /);
  assert.doesNotMatch(ledger, /<TripRootFab/);
  assert.doesNotMatch(ledger, /<TripListCard/, 'v3 cards are flat white views without Card borders');
  assert.match(ledger, /trip\.ledgerClosed/, 'closed ledger still blocks expense add');
  assert.doesNotMatch(
    ledger,
    />\s*장부 검색\s*<|기록명, 장소, 메모|어디에 많이 썼는지/,
    'no search or breakdown explanations',
  );
  assert.match(ledger, /V3Card/, 'reuses shared v3 primitives instead of duplicating them');
});

test('02 ledger: magnifier expands the search inline and 취소 collapses and clears it', () => {
  assert.equal(ledger.match(/<ExpenseHistorySection\s+key="history"/g)?.length, 4);
  assert.equal(ledger.match(/return renderEmptySearch\(search\)/g)?.length, 3);
  assert.match(ledger, /<Search /);
  assert.match(ledger, /accessibilityLabel="장부 검색 열기"/);
  assert.match(ledger, /const \[searchOpen, setSearchOpen\] = useState\(false\)/);
  assert.match(ledger, /const open = searchOpen \|\| Boolean\(query \|\| activeQuery\)/);
  assert.match(ledger, /\{open \? \(/);
  assert.match(ledger, /<SearchField/, 'reuses the shared search field');
  assert.match(ledger, />\s*취소\s*</);
  assert.match(ledger, /setSearchOpen\(false\);\s*onClear\(\);/, 'cancel clears the query so nothing stays filtered');
  assert.match(ledger, /autoFocus=\{searchOpen\}/, 'opening from the magnifier focuses the field');
  assert.match(ledger, /placeholder="지출 검색"/);
  assert.match(ledger, /Animated\.timing\(expand/, 'controlled horizontal expansion');
  assert.match(ledger, /outputRange: \['12%', '100%'\]/);
  assert.match(ledger, /if \(reduceMotion\) \{\s*expand\.setValue/, 'reduced motion snaps without animating');
  assert.match(ledger, /isReduceMotionEnabled/);
  assert.match(ledger, /accessibilityLiveRegion="polite"/);
});

test('03 settlement: approved audit layout without 이번 여행에서', () => {
  assert.doesNotMatch(settle, /이번 여행에서/);
  assert.match(settle, /buildSettlementReceiptViewModel/);
  assert.match(settle, /listTripExpenses/);
  const totals = settle.indexOf('section.basisRows.map');
  const receipts = settle.indexOf('section.receipts.map');
  const people = settle.indexOf('section.people.map');
  const transfers = settle.indexOf('section.transfers.map');
  assert.ok(totals > 0 && totals < receipts && receipts < people && people < transfers);
  assert.match(settle, /제외 내역/);
  assert.match(settle, /분담 합계/);
  assert.match(settle, /결제액 \/ 부담액/);
  assert.match(settle, /receipt\.emptyNotice/);
  assert.match(settle, /label=\"장부 확인하기\"/);
  assert.match(settle, /accessibilityState=\{\{ expanded/);
  assert.match(settle, /row\.payerName/);
  assert.match(settle, /row\.kindLabel/);
  assert.doesNotMatch(settle, /<TripListCard|<TransferRow|SecondaryButton/, 'flat audit cards only');
  assert.match(settle, /createSettlementShareAction/);
  assert.match(settle, /LedgerClosePanel/);
  assert.doesNotMatch(settle, /3인 정산 예시/, 'mock-only demo toggle stays out of the product');
});

test('03 settlement: share requires check and preview before any external share', () => {
  assert.match(settle, /정산의 지출과 분담 내역을 확인했어요/);
  assert.match(settle, /accessibilityRole="checkbox"/);
  assert.match(settle, /accessibilityState=\{\{ checked: confirmed, disabled \}\}/);
  assert.match(settle, />\s*최종 내역 미리보기\s*</);
  assert.match(settle, /const previewDisabled = disabled \|\| !confirmed/);
  const button = settle.slice(settle.indexOf('function SettlementRequestButton'));
  const preview = button.slice(button.indexOf('onPress={openPreview}') - 300, button.indexOf('최종 내역 미리보기'));
  assert.doesNotMatch(preview, /handleShare/, 'preview button never shares externally');
  assert.match(button, /onConfirm=\{\(\) => void handleShare\(\)\}/);
  assert.match(button, /confirmLabel="정산 내역 공유"/);
  assert.match(settle, /key=\{`share-\$\{loadVersion\}`\}/, 'reloaded data resets the check');
  assert.match(settle, /receipt\.canShare \? \(/, 'share UI only when the server returns transfers');
});

test('13 my settlements: flat tags and cardless empty state', () => {
  assert.match(inbox, /보낼 돈이 없어요/);
  assert.match(inbox, /받을 돈이 없어요/);
  assert.match(inbox, /완료된 정산이 없어요/);
  assert.match(inbox, /새 정산 요청이 오면 여기에 보여요\./);
  assert.match(inbox, /'정산 완료'/);
  assert.match(inbox, /<CheckCheck /);
  assert.match(styleBlock(inbox, 'tab'), /backgroundColor: v3\.section/);
  assert.match(inbox, /<V3Title>내 정산<\/V3Title>/);
  assert.match(styleBlock(inbox, 'tabSelected'), /backgroundColor: lc\.tagSelected/);
  assert.match(styleBlock(inbox, 'empty'), /marginTop: 110/);
  assert.doesNotMatch(styleBlock(inbox, 'empty'), /borderWidth|backgroundColor/);
});

test('display family only on titles, Pretendard for amounts', () => {
  for (const [text, names] of [
    [ledger, ['sectionTitle']],
    [settle, ['heroTitle', 'sectionTitle']],
    [inbox, ['emptyTitle']],
  ] as const) {
    for (const name of names) {
      const block = styleBlock(text, name);
      assert.match(block, /fontFamily: theme\.font\.family\.display/, `${name} uses display`);
      assert.doesNotMatch(block, /fontWeight/, `${name} must not set fontWeight with display`);
    }
  }
  for (const [text, name] of [
    [ledger, 'heroAmount'],
    [settle, 'amountText'],
  ] as const) {
    assert.match(styleBlock(text, name), /fontFamily: theme\.font\.family\.bold/, `${name} stays Pretendard`);
  }
  for (const text of [ledger, settle, inbox]) {
    assert.match(text, /trip-ui\/SecondaryScreenRows'/, 'reuses shared v3 primitives');
    assert.doesNotMatch(text, /shadow(Color|Opacity|Radius)|elevation:/, 'no shadows');
    assert.doesNotMatch(text, /'#[0-9A-Fa-f]{3,8}'/, 'colours come from theme.color.v3 or ledger-settlement-colors');
  }
});
