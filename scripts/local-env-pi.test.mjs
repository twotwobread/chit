import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createSession } from './local-env-core.mjs';
import { createPiLocalEnvHandler } from './local-env-pi.mjs';

function setup(t, options = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'chit-env-pi-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const target = path.join(root, 'settings.fixture');
  fs.writeFileSync(target, 'AUTH_TOKEN_SECRET=synthetic-private-signature\nOPENAI_API_KEY=\n', { mode: 0o600 });
  const calls = { open: 0, check: 0, read: 0, queue: 0, prompts: [] };
  const controller = new AbortController();
  const repository = { root, target };
  const provider = {
    check: async () => {
      calls.check++;
      return { authenticated: true, private: 'synthetic-secret', sources: ['GOOGLE_PLACES_API_KEY', 'GOOGLE_ROUTES_API_KEY', 'OPENAI_API_KEY'].map((key) => ({ key, metadataAccessible: true, versionEnabled: true, private: 'synthetic-secret' })) };
    },
    read: async () => { calls.read++; return 'synthetic-provider-secret'; },
  };
  const ctx = {
    cwd: root, mode: 'rpc', hasUI: true, isProjectTrusted: () => true,
    ui: { confirm: async (title, message, settings) => {
      calls.prompts.push({ title, message });
      if (options.confirm) return options.confirm(calls.prompts.length, settings, { root, target, controller });
      return true;
    } },
  };
  const handler = createPiLocalEnvHandler({
    checkoutRoot: root,
    resolve: () => repository,
    open: (repo) => { calls.open++; return createSession(repo); },
    makeProvider: () => provider,
    mutationQueue: async (_target, action) => { calls.queue++; return action(); },
    ...options.dependencies,
  });
  const run = (action = 'check', params = { action }) => handler(params, ctx, controller.signal);
  return { root, target, calls, ctx, controller, provider, handler, run };
}
function assertPrivate(result) {
  assert.equal(/synthetic-(private|provider|secret)/.test(JSON.stringify(result)), false);
}

test('check requires UI consent before file access; only fixed status fields escape', async (t) => {
  let f;
  f = setup(t, { confirm: () => { assert.equal(f.calls.open, 0); assert.equal(f.calls.check, 0); return true; } });
  const before = fs.readFileSync(f.target);
  const result = await f.run();
  assert.equal(result.isError, false);
  assert.equal(result.details.status, 'checked');
  assert.equal(f.calls.open, 1);
  assert.equal(f.calls.check, 1);
  assert.equal(f.calls.read, 0);
  assert.equal(f.calls.queue, 0);
  assert.equal(fs.readFileSync(f.target).equals(before), true);
  assertPrivate(result);
  assertPrivate(f.calls.prompts);
});

test('plan is local-only and returns sanitized plan, not content', async (t) => {
  const f = setup(t);
  const result = await f.run('plan');
  assert.equal(result.details.status, 'planned');
  assert.equal(result.details.plan.length, 4);
  assert.equal(f.calls.check + f.calls.read + f.calls.queue, 0);
  assertPrivate(result);
});

test('UI denial, undefined response or UI error cannot open file or run provider', async (t) => {
  for (const answer of [false, undefined, 'true', new Error('synthetic-secret')]) {
    const f = setup(t, { confirm: () => { if (answer instanceof Error) throw answer; return answer; } });
    const result = await f.run();
    assert.equal(result.isError, true);
    assert.equal(f.calls.open + f.calls.check + f.calls.read + f.calls.queue, 0);
    assertPrivate(result);
  }
});

test('noninteractive or untrusted contexts are rejected before prompt/access', async (t) => {
  for (const override of [{ hasUI: false }, { mode: 'print' }, { mode: 'json' }, { isProjectTrusted: () => false }, { isProjectTrusted: undefined }]) {
    const f = setup(t);
    Object.assign(f.ctx, override);
    const result = await f.run();
    assert.equal(result.isError, true);
    assert.equal(f.calls.open + f.calls.check + f.calls.read + f.calls.queue + f.calls.prompts.length, 0);
  }
});

test('unexpected cwd or tool arguments cannot select another target or bypass consent', async (t) => {
  const f = setup(t);
  for (const params of [{ action: 'read' }, { action: 'check', path: '/elsewhere' }, { action: 'apply', approved: true }, {}, null]) {
    assert.equal((await f.run('check', params)).isError, true);
  }
  f.ctx.cwd = os.tmpdir();
  assert.equal((await f.run()).isError, true);
  assert.equal(f.calls.open + f.calls.check + f.calls.read + f.calls.prompts.length, 0);
});

for (const action of ['check', 'plan']) {
  test(`${action} waits beyond 60 seconds without access until explicit UI approval`, async (t) => {
    // Given a user switching between sessions, When they return after five minutes,
    // Then consent is still pending and no file/provider access preceded approval.
    t.mock.timers.enable({ apis: ['setTimeout'] });
    let approve, settings;
    const f = setup(t, { confirm: (_count, options) => {
      settings = options;
      return new Promise((resolve) => { approve = resolve; });
    } });
    t.after(() => f.controller.abort());
    let settled = false;
    const pending = f.run(action).then((result) => { settled = true; return result; });
    await new Promise((resolve) => setImmediate(resolve));
    t.mock.timers.tick(300_000);
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(settled, false);
    assert.deepEqual(settings, { signal: f.controller.signal });
    assert.equal(f.calls.open + f.calls.check + f.calls.read + f.calls.queue, 0);
    assert.equal(f.calls.prompts.length, 1);
    approve(true);
    const result = await pending;
    assert.equal(result.details.status, action === 'check' ? 'checked' : 'planned');
    assert.equal(f.calls.open, 1);
    assert.equal(f.calls.check, action === 'check' ? 1 : 0);
    assert.equal(f.calls.read + f.calls.queue, 0);
    assertPrivate(result);
  });
}

test('apply keeps exact-plan approval pending without fetch or write until explicit consent', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let approve, settings;
  const f = setup(t, { confirm: (count, options) => {
    if (count === 1) return true;
    settings = options;
    return new Promise((resolve) => { approve = resolve; });
  } });
  t.after(() => f.controller.abort());
  const before = fs.readFileSync(f.target);
  let settled = false;
  const pending = f.run('apply').then((result) => { settled = true; return result; });
  await new Promise((resolve) => setImmediate(resolve));
  t.mock.timers.tick(300_000);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(settled, false);
  assert.deepEqual(settings, { signal: f.controller.signal });
  assert.equal(f.calls.open, 1);
  assert.equal(f.calls.queue, 1);
  assert.equal(f.calls.check + f.calls.read, 0);
  assert.equal(f.calls.prompts.length, 2);
  assert.equal(fs.readFileSync(f.target).equals(before), true);
  approve(true);
  const result = await pending;
  assert.equal(result.details.status, 'applied');
  assert.equal(f.calls.read, 3);
  assertPrivate(result);
});

test('abort ends an unresponsive UI wait; late approval cannot revive or authorize the next request', async (t) => {
  let approve;
  const f = setup(t, { confirm: () => new Promise((resolve) => { approve = resolve; }) });
  const pending = f.run();
  await new Promise((resolve) => setImmediate(resolve));
  f.controller.abort(); // Also represents the extension's session_shutdown signal.
  assert.equal((await pending).details.status, 'cancelled');
  approve(true);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(f.calls.open + f.calls.check + f.calls.read + f.calls.queue, 0);
  // The busy guard must be released, but a new call still needs its own approval.
  f.ctx.ui.confirm = async () => false;
  const next = await f.handler({ action: 'check' }, f.ctx, new AbortController().signal);
  assert.equal(next.details.status, 'cancelled');
  assert.equal(f.calls.open + f.calls.check + f.calls.read, 0);
});

test('abort during pending apply approval leaves original and ignores late consent', async (t) => {
  let approve;
  const f = setup(t, { confirm: (count) => count === 1 ? true : new Promise((resolve) => { approve = resolve; }) });
  const before = fs.readFileSync(f.target);
  const pending = f.run('apply');
  await new Promise((resolve) => setImmediate(resolve));
  f.controller.abort();
  assert.equal((await pending).details.status, 'cancelled');
  approve(true);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(f.calls.read, 0);
  assert.equal(fs.readFileSync(f.target).equals(before), true);
  assert.deepEqual(fs.readdirSync(f.root), ['settings.fixture']);
});

test('file changes during a long apply approval wait fail closed after late approval', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let approve;
  const f = setup(t, { confirm: (count) => count === 1 ? true : new Promise((resolve) => { approve = resolve; }) });
  t.after(() => f.controller.abort());
  const pending = f.run('apply');
  await new Promise((resolve) => setImmediate(resolve));
  t.mock.timers.tick(300_000);
  await new Promise((resolve) => setImmediate(resolve));
  fs.appendFileSync(f.target, 'USER_EDIT=keep\n');
  const edited = fs.readFileSync(f.target);
  approve(true);
  assert.equal((await pending).details.status, 'failed');
  assert.equal(f.calls.read, 0);
  assert.equal(fs.readFileSync(f.target).equals(edited), true);
});

test('abort before or during approval cannot read file', async (t) => {
  const first = setup(t);
  first.controller.abort();
  assert.equal((await first.run()).isError, true);
  assert.equal(first.calls.open + first.calls.prompts.length, 0);
  const f = setup(t, { confirm: (_count, _settings, { controller }) => { controller.abort(); return true; } });
  assert.equal((await f.run()).isError, true);
  assert.equal(f.calls.open, 0);
});

test('apply has separate read and exact-plan/ownership approval; denial leaves original', async (t) => {
  const f = setup(t, { confirm: (count) => count === 1 });
  const before = fs.readFileSync(f.target);
  const result = await f.run('apply');
  assert.equal(result.isError, true);
  assert.equal(f.calls.prompts.length, 2);
  assert.equal(f.calls.queue, 1);
  assert.equal(f.calls.read, 0);
  assert.equal(fs.readFileSync(f.target).equals(before), true);
  assert.equal(f.calls.prompts[1].message.includes('단독 변경 담당'), true);
  assert.equal(f.calls.prompts[1].message.includes('i-um-staging-openai-api-key'), true);
  assertPrivate(f.calls.prompts);
});

test('approved apply reuses core then repeat does not fetch or rotate', async (t) => {
  const f = setup(t);
  const result = await f.run('apply');
  assert.equal(result.details.status, 'applied');
  assert.equal(result.details.changed.length, 3);
  assert.equal(f.calls.read, 3);
  assertPrivate(result);
  const before = fs.readFileSync(f.target);
  assert.equal((await f.run('apply')).details.status, 'unchanged');
  assert.equal(f.calls.read, 3);
  assert.equal(fs.readFileSync(f.target).equals(before), true);
});

test('file edit while approving latest plan causes conflict, not overwrite', async (t) => {
  const f = setup(t, { confirm: (count, _settings, { target }) => {
    if (count === 2) fs.appendFileSync(target, 'USER_EDIT=keep\n');
    return true;
  } });
  assert.equal((await f.run('apply')).isError, true);
  assert.equal(f.calls.read, 0);
  assert.equal(fs.readFileSync(f.target, 'utf8').includes('USER_EDIT=keep'), true);
});

test('abort during secret fetch prevents file changes and releases lock', async (t) => {
  const f = setup(t);
  const before = fs.readFileSync(f.target);
  f.provider.read = async (_rule, { signal }) => { assert.equal(signal, f.controller.signal); f.controller.abort(); return 'synthetic-provider-secret'; };
  const result = await f.run('apply');
  assert.equal(result.isError, true);
  assert.equal(fs.readFileSync(f.target).equals(before), true);
  assert.deepEqual(fs.readdirSync(f.root), ['settings.fixture']);
  assertPrivate(result);
});

test('errors in core/provider/queue are sanitized', async (t) => {
  const f = setup(t, { dependencies: { open: () => { throw new Error('synthetic-secret'); } } });
  assertPrivate(await f.run());
  const g = setup(t);
  g.provider.read = async () => { throw new Error('synthetic-secret'); };
  assertPrivate(await g.run('apply'));
  const h = setup(t, { dependencies: { mutationQueue: () => { throw new Error('synthetic-secret'); } } });
  assertPrivate(await h.run('apply'));
});

test('busy request is rejected and receives no shared approval', async (t) => {
  let resolvePrompt;
  const f = setup(t, { confirm: () => new Promise((resolve) => { resolvePrompt = resolve; }) });
  const first = f.run();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal((await f.run()).details.status, 'busy');
  resolvePrompt(false);
  await first;
  assert.equal(f.calls.open, 0);
});

test('abort while queued for mutation prevents even opening the file', async (t) => {
  let f;
  f = setup(t, { dependencies: { mutationQueue: async (_target, work) => { f.controller.abort(); return work(); } } });
  assert.equal((await f.run('apply')).isError, true);
  assert.equal(f.calls.open + f.calls.read, 0);
});

test('mutating action during consent cannot turn a read into apply', async (t) => {
  const params = { action: 'check' };
  const f = setup(t, { confirm: () => { params.action = 'apply'; return true; } });
  const result = await f.run('check', params);
  assert.equal(result.details.status, 'checked');
  assert.equal(f.calls.queue + f.calls.read, 0);
});

test('malformed internal plan is rejected without reflecting secret fields', async (t) => {
  const f = setup(t, { dependencies: { open: () => ({ plan: () => [{ key: 'synthetic-secret', action: 'keep' }] }) } });
  const result = await f.run('plan');
  assert.equal(result.isError, true);
  assertPrivate(result);
});

test('apply requires a fresh UI decision on every call', async (t) => {
  const f = setup(t);
  await f.run('apply');
  assert.equal(f.calls.prompts.length, 2);
  await f.run('apply');
  assert.equal(f.calls.prompts.length, 4);
});

test('context changes while approval waits invalidate authorization', async (t) => {
  let f;
  f = setup(t, { confirm: () => { f.ctx.cwd = os.tmpdir(); return true; } });
  assert.equal((await f.run()).isError, true);
  assert.equal(f.calls.open, 0);
});
