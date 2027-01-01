import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const currentDir = dirname(fileURLToPath(import.meta.url));
const mobileRoot = resolve(currentDir, '../..');

function source(relativePath: string): string {
  return readFileSync(resolve(mobileRoot, relativePath), 'utf8');
}

test('settlement summary follows the v3 audit layout and keeps net direction in text', () => {
  const settleSource = source('app/trips/[tripId]/(tabs)/settle.tsx');

  assert.doesNotMatch(
    settleSource,
    /backgroundColor: theme\.color\.chit\.charcoal/,
    'settlement hero should avoid the retired Dark Graphite compatibility alias',
  );
  assert.doesNotMatch(settleSource, /LIVE SETTLEMENT/, 'settlement copy should avoid the old Pure Dark hero wording');
  assert.match(settleSource, /정산 장부/, 'expected visible Ledger wording linking to the settlement detail');
  const rows = source('lib/trip-ui/SettlementConclusions.tsx');
  assert.match(settleSource, /<SettlementConclusions/);
  assert.match(source('app/trips/[tripId]/settlement-detail.tsx'), /<SettlementConclusions/);
  assert.match(rows, /row\.netLabel/);
  assert.match(rows, /row\.netAmountLabel/);
  assert.match(rows, /<BottomSheet/);
  assert.match(rows, /selectSettlementEvidence/);
});

test('settlement detail keeps evidence lists light while reusing expense category markers', () => {
  const detailSource = source('app/trips/[tripId]/settlement-detail.tsx');

  assert.match(detailSource, /ExpenseRow/, 'expected dense evidence rows to reuse category-marked expense rows');
  assert.match(detailSource, /expenseEvidenceCard/, 'expected a light wrapper around each evidence row and splits');
  assert.doesNotMatch(
    detailSource,
    /backgroundColor: theme\.color\.chit\.charcoal/,
    'settlement detail evidence should stay Paper/White instead of a dark hero',
  );
});

test('confirmed settlement summary can be copied independently of the share provider', () => {
  const screen = source('app/trips/[tripId]/(tabs)/settle.tsx');
  assert.match(screen, /<SettlementCopyButton disabled=\{previewDisabled\} message=\{message\}/);
  const button = source('lib/trip-ui/SettlementCopyButton.tsx');
  assert.match(button, /Clipboard\.setStringAsync\(message\)/);
  assert.match(button, /accessibilityLiveRegion="polite"/);
});

test('transfer and personal cards fill the centered ledger and separate each heading from its rows', () => {
  const rows = source('lib/trip-ui/SettlementConclusions.tsx').replace(/\s+/g, ' ');
  for (const heading of ['송금 안내', '개인별 내역']) {
    assert.ok(
      rows.includes(`<View style={styles.section}> <V3SectionHeader title="${heading}" /> <V3Card>`),
      `${heading} needs the available content width and header spacing`,
    );
  }
  assert.match(rows, /section: \{[^}]*alignSelf: 'stretch'[^}]*gap: V3_SECTION_GAP/);
  assert.ok(rows.includes('${row.fromName} → ${row.toName}'));
  assert.ok(rows.includes('accessibilityLabel={`${name}, ${net}, ${basis}`}'));
  assert.match(rows, /label=\{title\}\s+trailing=\{row\.amountLabel\}[\s\S]*?accessibilityLabel=\{description\}/);
  assert.match(rows, /label=\{name\}\s+caption=\{basis\}\s+trailing=\{net\}/);
});
