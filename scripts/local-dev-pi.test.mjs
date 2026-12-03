import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createPiLocalDevHandler } from './local-dev-pi.mjs';

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'chit-dev-ui-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const calls = { resolve: 0, run: 0, prompts: 0 };
  const controller = new AbortController();
  const ctx = { cwd: root, mode: 'rpc', hasUI: true, isProjectTrusted: () => true, ui: {
    confirm: async (_title, _message, options) => { calls.prompts++; assert.equal(options.timeout, undefined); assert.equal(calls.run, 0); return true; },
  } };
  const handler = createPiLocalDevHandler({ checkoutRoot: root,
    resolve: () => { calls.resolve++; return { root }; },
    run: async () => { calls.run++; return { status: 'running', owner: true, ready: true, private: 'synthetic-secret' }; },
  });
  return { root, calls, controller, ctx, handler, invoke: (params = { action: 'start' }) => handler(params, ctx, controller.signal) };
}

test('all dev actions require UI before repository/state/config access; result is bounded', async (t) => {
  for (const action of ['start', 'status', 'stop']) {
    const f = fixture(t);
    f.ctx.ui.confirm = async () => { assert.equal(f.calls.resolve + f.calls.run, 0); return true; };
    const result = await f.invoke({ action });
    assert.equal(result.details.status, 'running');
    assert.equal(f.calls.run, 1);
    assert.equal(JSON.stringify(result).includes('synthetic-secret'), false);
  }
});

test('no UI, untrusted context, wrong cwd, extra input and nonboolean approval cannot execute', async (t) => {
  for (const override of [{ hasUI: false }, { mode: 'print' }, { isProjectTrusted: () => false }, { cwd: os.tmpdir() }]) {
    const f = fixture(t); Object.assign(f.ctx, override);
    assert.equal((await f.invoke()).isError, true);
    assert.equal(f.calls.resolve + f.calls.run, 0);
  }
  const f = fixture(t);
  for (const params of [{ action: 'start', command: 'arbitrary' }, { action: 'start', env: {} }, { action: 'restart' }, {}]) assert.equal((await f.invoke(params)).isError, true);
  for (const answer of [false, undefined, 'true']) {
    f.ctx.ui.confirm = async () => answer;
    assert.equal((await f.invoke()).details.status, 'cancelled');
  }
  assert.equal(f.calls.resolve + f.calls.run, 0);
});

test('dev consent waits indefinitely, abort cancels, and late approval cannot launch', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const f = fixture(t);
  let answer, settled = false;
  f.ctx.ui.confirm = () => new Promise((resolve) => { answer = resolve; });
  const pending = f.invoke().then((r) => { settled = true; return r; });
  await new Promise((resolve) => setImmediate(resolve));
  t.mock.timers.tick(300000);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(settled, false);
  assert.equal((await f.invoke()).details.status, 'busy');
  f.controller.abort();
  assert.equal((await pending).details.status, 'cancelled');
  answer(true);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(f.calls.resolve + f.calls.run, 0);
});

test('context changes during approval cannot execute; thrown provider errors are not reflected', async (t) => {
  const f = fixture(t);
  f.ctx.ui.confirm = async () => { f.ctx.cwd = os.tmpdir(); return true; };
  assert.equal((await f.invoke()).details.status, 'blocked');
  assert.equal(f.calls.run, 0);
  const handler = createPiLocalDevHandler({ checkoutRoot: f.root, resolve: () => { throw new Error('synthetic-secret'); } });
  f.ctx.cwd = f.root; f.ctx.ui.confirm = async () => true;
  assert.equal(JSON.stringify(await handler({ action: 'start' }, f.ctx)).includes('synthetic-secret'), false);
});
