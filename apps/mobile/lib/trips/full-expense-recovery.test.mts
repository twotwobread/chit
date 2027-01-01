import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

for (const tab of ['expenses', 'settle']) {
  test(tab + ' renders local recovery independently of a successful server load', () => {
    const screen = source('../../app/trips/[tripId]/(tabs)/' + tab + '.tsx');
    assert.match(screen, /<FullExpenseRecovery/);
    assert.ok(screen.indexOf('<FullExpenseRecovery') < screen.indexOf("{state.status === 'loading'"));
  });
}
