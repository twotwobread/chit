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
  assert.match(settleSource, /row\.netLabel/, 'net direction stays readable to assistive tech, not color alone');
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
