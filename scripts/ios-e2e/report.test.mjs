import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

for (const [ui, db, missing, expected] of [
  ['success', 'success', false, 'PASS'],
  ['failure', 'success', false, 'FAIL'],
  ['success', 'failure', false, 'FAIL'],
  ['success', 'success', true, 'FAIL'],
  ['skipped', 'skipped', true, 'NOT RUN'],
]) {
  test(`UI ${ui}, DB ${db}, missing image ${missing}`, (t) => {
    const cwd = mkdtempSync(join(tmpdir(), 'ios-report-'));
    t.after(() => rmSync(cwd, { recursive: true, force: true }));
    mkdirSync(join(cwd, 'evidence'));
    for (const name of [
      'entry.png',
      'login.png',
      'home.png',
      'review.png',
      'created.png',
      'reloaded.png',
      'results.xml',
      'maestro.log',
      'database.txt',
      'final.png',
    ]) {
      if (!missing || name !== 'created.png') writeFileSync(join(cwd, 'evidence', name), 'test');
    }
    const run = spawnSync('bash', [resolve('scripts/ios-e2e/report.sh')], {
      cwd,
      env: {
        ...process.env,
        UI: ui,
        DB: db,
        GITHUB_SHA: 'abc',
        GITHUB_RUN_ID: '123',
        GITHUB_RUN_ATTEMPT: '1',
        GITHUB_STEP_SUMMARY: 'summary',
      },
    });
    assert.equal(run.status, expected === 'PASS' ? 0 : 1);
    const report = readFileSync(join(cwd, 'evidence/report.md'), 'utf8');
    assert.ok(report.includes('**' + expected + '**'));
    assert.equal(report, readFileSync(join(cwd, 'summary'), 'utf8'));
  });
}
