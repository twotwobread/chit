import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createSession, parseDocument, createGcloudProvider, publicFailure } from './local-env-core.mjs';
import { LOCAL_ENV_CONFIG } from './local-env-config.mjs';
import { runLocalEnv, resolveRepository } from './local-env.mjs';

function fixture(t, content = 'AUTH_TOKEN_SECRET=existing\nOPENAI_API_KEY=\n') {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'chit-local-env-test-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const target = path.join(root, 'settings.fixture');
  fs.writeFileSync(target, content, { mode: 0o600 });
  return { root, target, open: () => createSession({ root, target }) };
}
const fakeProvider = { read: async () => 'fixture-value' };

test('missing values only; existing signature and unknown lines survive; repeat is no-op', async (t) => {
  const original = '# untouched\nAUTH_TOKEN_SECRET=existing\nCUSTOM="hello world"\nOPENAI_API_KEY= # empty\n';
  const f = fixture(t, original);
  const first = f.open();
  assert.equal(first.plan().filter((entry) => entry.action === 'fetch').length, 3);
  const result = await first.apply(fakeProvider);
  const saved = fs.readFileSync(f.target, 'utf8');
  assert.equal(saved.includes('AUTH_TOKEN_SECRET=existing\nCUSTOM="hello world"'), true);
  assert.equal(result.changed.length, 3);
  assert.equal(fs.statSync(f.target).mode & 0o777, 0o600);
  const second = await f.open().apply({ read: () => { throw new Error('must not fetch'); } });
  assert.equal(second.changed.length, 0);
  assert.equal(fs.readFileSync(f.target, 'utf8') === saved, true);
});

test('provider failure is sanitized and leaves original bytes intact', async (t) => {
  const f = fixture(t);
  const before = fs.readFileSync(f.target);
  let count = 0;
  let caught;
  try {
    await f.open().apply({ read: async () => {
      if (++count === 2) throw new Error('synthetic-sensitive-marker');
      return 'fixture-value';
    } });
  } catch (error) { caught = error; }
  assert.equal(publicFailure(caught).includes('synthetic-sensitive-marker'), false);
  assert.equal(fs.readFileSync(f.target).equals(before), true);
  assert.deepEqual(fs.readdirSync(f.root), ['settings.fixture']);
});

test('Google fallback prevents effective configuration replacement', async (t) => {
  const f = fixture(t, 'GOOGLE_MAPS_API_KEY=legacy\nAUTH_TOKEN_SECRET=old\nOPENAI_API_KEY=old\n');
  const plan = f.open().plan();
  assert.equal(plan.every((entry) => entry.action === 'keep'), true);
  assert.equal(plan.filter((entry) => entry.via === 'GOOGLE_MAPS_API_KEY').length, 2);
  assert.equal(JSON.stringify(plan).includes('legacy'), false);
});

test('local signature is generated once and never fetched', async (t) => {
  const f = fixture(t, 'AUTH_TOKEN_SECRET=\nGOOGLE_MAPS_API_KEY=old\nOPENAI_API_KEY=old\n');
  await f.open().apply({ read: () => { throw new Error('unexpected'); } });
  const first = fs.readFileSync(f.target);
  assert.equal(parseDocument(first.toString()).values.get('AUTH_TOKEN_SECRET').length, 64);
  await f.open().apply(fakeProvider);
  assert.equal(fs.readFileSync(f.target).equals(first), true);
});

test('ambiguous syntax and duplicate keys fail closed without echo', () => {
  for (const text of ['A=x\nA=y', 'A=$(bad)', 'A=`bad`', 'A="unterminated', 'A="${HOME}"', 'A=x;bad', 'A="multi\nline"', 'not-an-assignment', "A=''#not-a-shell-comment", 'A=#ambiguous', "A= 'not-a-shell-value'"]) {
    assert.throws(() => parseDocument(text), (error) => publicFailure(error) === '설정 파일 형식을 안전하게 해석할 수 없습니다.');
  }
});

test('quoted values, comments, export, CRLF and special data are supported', async (t) => {
  const f = fixture(t, 'export AUTH_TOKEN_SECRET="existing"\r\nOPENAI_API_KEY=\r\n');
  const value = 'fixture $HOME `text` # & spaces \\ end';
  await f.open().apply({ read: async () => value });
  const content = fs.readFileSync(f.target, 'utf8');
  assert.equal(parseDocument(content).values.get('OPENAI_API_KEY') === value, true);
  assert.equal(content.startsWith('export AUTH_TOKEN_SECRET="existing"\r\n'), true);
  assert.equal(/(?<!\r)\n/.test(content), false);
});

test('unsupported provider values do not change file', async (t) => {
  for (const value of ["quote'bad", 'multi\nline', 'bad\u0000data', '', '   ']) {
    const f = fixture(t);
    const before = fs.readFileSync(f.target);
    await assert.rejects(f.open().apply({ read: async () => value }));
    assert.equal(fs.readFileSync(f.target).equals(before), true);
  }
});

test('file changed after plan or during fetch is preserved rather than overwritten', async (t) => {
  const f = fixture(t);
  const session = f.open();
  fs.appendFileSync(f.target, 'USER_CHANGE=keep\n');
  await assert.rejects(session.apply(fakeProvider));
  const next = f.open();
  await assert.rejects(next.apply({ read: async () => {
    fs.appendFileSync(f.target, '# concurrent\n');
    return 'fixture-value';
  } }));
  assert.equal(fs.readFileSync(f.target, 'utf8').includes('USER_CHANGE=keep'), true);
  assert.equal(fs.readFileSync(f.target, 'utf8').includes('fixture-value'), false);
});

test('another tool invocation cannot apply while first holds lock', async (t) => {
  const f = fixture(t);
  const first = f.open();
  const second = f.open();
  let attempted = false;
  await first.apply({ read: async () => {
    if (!attempted) {
      attempted = true;
      await assert.rejects(second.apply(fakeProvider));
    }
    return 'fixture-value';
  } });
});

test('root symlink, hardlink, outside target and wrong worktree link are rejected', (t) => {
  const f = fixture(t);
  const linked = path.join(f.root, 'linked');
  fs.symlinkSync(f.target, linked);
  assert.throws(() => createSession({ root: f.root, target: linked }));
  assert.throws(() => createSession({ root: f.root, target: path.join(f.root, 'sub', 'settings.fixture') }));
  const hard = path.join(f.root, 'hard');
  fs.linkSync(f.target, hard);
  assert.throws(() => f.open());
  fs.unlinkSync(hard);
  assert.throws(() => createSession({ root: f.root, target: f.target, alias: hard }));
});

test('expected worktree symlink remains linked; retargeting aborts', async (t) => {
  const f = fixture(t);
  const worktree = path.join(f.root, '.worktrees', 'fixture');
  fs.mkdirSync(worktree, { recursive: true });
  const alias = path.join(worktree, 'settings.fixture');
  fs.symlinkSync(f.target, alias);
  await createSession({ root: f.root, target: f.target, alias }).apply(fakeProvider);
  assert.equal(fs.lstatSync(alias).isSymbolicLink(), true);
  const session = createSession({ root: f.root, target: f.target, alias });
  fs.unlinkSync(alias);
  fs.symlinkSync(path.join(f.root, 'other'), alias);
  await assert.rejects(session.apply(fakeProvider));
});

test('CLI orchestration never prints values, including provider errors; denial never fetches', async (t) => {
  const f = fixture(t);
  const output = [];
  const provider = { read: async () => { throw new Error('synthetic-sensitive-marker'); } };
  const run = (command, approve) => runLocalEnv({ command, session: f.open(), provider, confirm: async () => approve, output: (line) => output.push(line) });
  assert.equal(await run('plan', false), 0);
  assert.equal(await run('apply', false), 0);
  assert.equal(await run('apply', true), 1);
  assert.equal(output.join('\n').includes('synthetic-sensitive-marker'), false);
  assert.equal(output.join('\n').includes('existing'), false);
});

test('repository discovery confines worktrees without reading target files', (t) => {
  const f = fixture(t);
  fs.mkdirSync(path.join(f.root, '.git'));
  const worktree = path.join(f.root, '.worktrees', 'fixture');
  fs.mkdirSync(worktree, { recursive: true });
  const execute = (_file, args) => args.includes('--show-toplevel') ? worktree : path.join(f.root, '.git');
  const result = resolveRepository({ cwd: worktree, execute });
  assert.equal(result.root, f.root);
  assert.equal(path.dirname(result.target), f.root);
  const outside = path.join(f.root, 'unexpected-checkout');
  fs.mkdirSync(outside);
  assert.throws(() => resolveRepository({ cwd: outside, execute: (_file, args) => args.includes('--show-toplevel') ? outside : path.join(f.root, '.git') }));
});

test('untrusted permissions and symlinked worktree parents fail closed', (t) => {
  const f = fixture(t);
  fs.chmodSync(f.target, 0o666);
  assert.throws(() => f.open());
  fs.chmodSync(f.target, 0o600);
  fs.chmodSync(f.root, 0o777);
  assert.throws(() => f.open());
  fs.chmodSync(f.root, 0o700);
  fs.mkdirSync(path.join(f.root, 'elsewhere'));
  fs.mkdirSync(path.join(f.root, '.worktrees'));
  fs.symlinkSync(path.join(f.root, 'elsewhere'), path.join(f.root, '.worktrees', 'redirect'));
  fs.symlinkSync(f.target, path.join(f.root, 'elsewhere', 'settings.fixture'));
  assert.throws(() => createSession({ root: f.root, target: f.target, alias: path.join(f.root, '.worktrees', 'redirect', 'settings.fixture') }));
});

test('successful CLI output contains no fetched or generated values', async (t) => {
  const f = fixture(t);
  const output = [];
  const code = await runLocalEnv({ command: 'apply', session: f.open(), provider: fakeProvider, confirm: async () => true, output: (line) => output.push(line) });
  assert.equal(code, 0);
  assert.equal(output.join('\n').includes('fixture-value'), false);
  assert.equal(output.join('\n').includes('existing'), false);
});

test('mapping is immutable and cannot add arbitrary shell or destination fields', () => {
  assert.throws(() => { LOCAL_ENV_CONFIG.project = 'other'; });
  assert.throws(() => { LOCAL_ENV_CONFIG.variables[1].secret = 'other'; });
  assert.throws(() => { LOCAL_ENV_CONFIG.variables.push({ command: 'arbitrary' }); });
});

test('GCP metadata cancellation stops additional requests and passes signal to process', async () => {
  const controller = new AbortController();
  let count = 0;
  const provider = createGcloudProvider({ execute: async (_file, _args, options) => {
    count++;
    assert.equal(options.signal, controller.signal);
    controller.abort();
    throw new Error('synthetic-sensitive-marker');
  } });
  await assert.rejects(provider.check({ signal: controller.signal }), (error) => !publicFailure(error).includes('synthetic-sensitive-marker'));
  assert.equal(count, 1);
});

test('GCP uses fixed project/secret arguments, metadata only for check, sanitized failures', async () => {
  const calls = [];
  const provider = createGcloudProvider({ executable: '/fixture/gcloud', execute: async (file, args, options) => {
    calls.push({ file, args, options });
    return { stdout: args[0] === 'auth' ? 'fixture-account\n' : args.includes('describe') ? 'ENABLED\n' : `${Buffer.from('fixture-value').toString('base64')}\n` };
  } });
  const status = await provider.check();
  assert.equal(status.authenticated, true);
  assert.equal(status.sources.every((item) => item.versionEnabled), true);
  assert.equal(calls.some(({ args }) => args.includes('access')), false);
  assert.equal(JSON.stringify(status).includes('fixture-account'), false);
  const rule = LOCAL_ENV_CONFIG.variables.find((entry) => entry.source === 'gcp');
  assert.equal(await provider.read(rule), 'fixture-value');
  const last = calls.at(-1);
  assert.equal(last.args.includes('--project=i-um-488511'), true);
  assert.equal(last.options.shell, false);
  assert.equal(last.args.includes('--format=get(payload.data)'), true);
  assert.equal(last.options.env.CLOUDSDK_CORE_LOG_HTTP, 'false');
  assert.equal(last.options.env.CLOUDSDK_CORE_DISABLE_FILE_LOGGING, 'true');
  const newlineProvider = createGcloudProvider({ execute: async () => ({ stdout: `${Buffer.from('fixture-value\n').toString('base64')}\n` }) });
  assert.equal((await newlineProvider.read(rule)).endsWith('\n'), true);
  const corruptProvider = createGcloudProvider({ execute: async () => ({ stdout: 'not base64!' }) });
  await assert.rejects(corruptProvider.read(rule));
  await assert.rejects(provider.read({ ...rule, secret: 'other-project-secret' }));
  const failing = createGcloudProvider({ execute: async () => { throw new Error('synthetic-sensitive-marker'); } });
  await assert.rejects(failing.read(rule), (error) => !publicFailure(error).includes('synthetic-sensitive-marker'));
});
