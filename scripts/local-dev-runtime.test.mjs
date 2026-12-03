import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import net from 'node:net';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { serveLocalDev, runLocalDev, control, controlLocation, minimalBuildEnvironment, probe } from './local-dev-runtime.mjs';

async function unusedPort() {
  const server = net.createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  await new Promise((resolve) => server.close(resolve));
  return port;
}
async function fixture(t, overrides = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'chit-dev-'));
  fs.mkdirSync(path.join(root, '.git'), { mode: 0o700 });
  const target = path.join(root, 'settings.fixture');
  const port = await unusedPort();
  const content = `DATABASE_URL=postgres://fixture:fixture@127.0.0.1:5432/fixture
AUTH_TOKEN_SECRET=synthetic-private-signature
OBJECT_STORAGE_PROVIDER=minio
OBJECT_STORAGE_BUCKET=fixture
OBJECT_STORAGE_ENDPOINT=http://127.0.0.1:9000
OBJECT_STORAGE_ACCESS_KEY=synthetic-access
OBJECT_STORAGE_SECRET_KEY=synthetic-secret
PORT=${port}
NODE_OPTIONS=--inspect
UNRELATED=synthetic-not-forwarded
`;
  fs.writeFileSync(target, content, { mode: 0o600 });
  const controller = new AbortController();
  const calls = { builds: 0, launches: 0 };
  const repository = { root, target };
  let pending, reported;
  const report = new Promise((resolve) => { reported = resolve; });
  const options = { repository, checkout: root, signal: controller.signal, report: reported,
    build: async (_checkout, binary) => {
      calls.builds++;
      fs.writeFileSync(binary, `const http = require('node:http');
const ok = process.env.AUTH_TOKEN_SECRET === 'synthetic-private-signature' && !process.env.NODE_OPTIONS && !process.env.UNRELATED && process.env.API_LISTEN_HOST === '127.0.0.1';
const server = http.createServer((req, res) => { res.setHeader('X-Chit-Local-Instance', process.env.CHIT_LOCAL_DEV_INSTANCE); res.writeHead(ok ? 200 : 503); res.end('fixture only'); });
server.listen(Number(process.env.PORT), process.env.API_LISTEN_HOST);
process.on('SIGTERM', () => server.close(() => process.exit(0)));
console.error('synthetic-private-signature');
`);
    },
    launch: (binary, env) => { calls.launches++; return spawn(process.execPath, [binary], { env, stdio: 'ignore' }); },
    readinessMs: 2000,
    ...overrides,
  };
  t.after(async () => {
    controller.abort();
    if (pending) await pending;
    fs.rmSync(root, { recursive: true, force: true });
  });
  return { root, target, repository, port, content, controller, calls, options,
    start: () => { pending = serveLocalDev(options); return report; },
    finished: () => pending,
  };
}

test('fixed runtime start/status/stop uses file settings only in API child; repeat is no-op', async (t) => {
  const f = await fixture(t);
  const before = fs.readFileSync(f.target);
  const started = await f.start();
  assert.equal(started.status, 'running');
  assert.equal(JSON.stringify(started).includes('synthetic'), false);
  assert.equal(fs.readFileSync(f.target).equals(before), true);
  assert.equal((await runLocalDev('start', { checkout: f.root, repository: f.repository, launch: () => { throw new Error('duplicate'); } })).status, 'running');
  // Status/stop must not reopen the settings, even when the file is no longer there.
  fs.unlinkSync(f.target);
  const status = await runLocalDev('status', { checkout: f.root, repository: f.repository });
  assert.deepEqual(status, { status: 'running', owner: true, healthy: true, ready: true });
  assert.equal((await runLocalDev('stop', { checkout: f.root, repository: f.repository })).status, 'stopped');
  await f.finished();
  assert.deepEqual(f.calls, { builds: 1, launches: 1 });
  assert.deepEqual(fs.readdirSync(path.join(f.root, '.git', 'chit-local-dev')), []);
});

test('different checkout can inspect but cannot start over or stop owned API', async (t) => {
  const f = await fixture(t);
  assert.equal((await f.start()).status, 'running');
  const options = { checkout: path.join(f.root, '.worktrees', 'other'), repository: f.repository };
  assert.equal((await runLocalDev('status', options)).owner, false);
  assert.equal((await runLocalDev('start', options)).status, 'busy');
  assert.equal((await runLocalDev('stop', options)).status, 'blocked');
  assert.equal((await control(f.repository, 'status', f.root)).status, 'running');
});

test('missing settings or build failure never launch and report no raw diagnostics', async (t) => {
  const missing = await fixture(t);
  fs.writeFileSync(missing.target, 'AUTH_TOKEN_SECRET=synthetic-private-signature\n');
  assert.equal((await missing.start()).status, 'missing_settings');
  await missing.finished();
  assert.equal(missing.calls.launches + missing.calls.builds, 0);
  const failed = await fixture(t, { build: async () => { throw new Error('synthetic-secret'); } });
  const result = await failed.start();
  await failed.finished();
  assert.equal(result.status, 'failed');
  assert.equal(JSON.stringify(result).includes('synthetic'), false);
  assert.equal(failed.calls.launches, 0);
});

test('settings changed while building are not silently used to launch', async (t) => {
  const f = await fixture(t);
  const originalBuild = f.options.build;
  f.options.build = async (...args) => { await originalBuild(...args); fs.appendFileSync(f.target, '# external change\n'); };
  assert.equal((await f.start()).status, 'failed');
  await f.finished();
  assert.equal(f.calls.launches, 0);
  assert.equal(fs.readFileSync(f.target, 'utf8').endsWith('# external change\n'), true);
});

test('stop sends its ownership-checked command without a preliminary status query', async (t) => {
  const f = await fixture(t);
  const location = controlLocation(f.repository, true);
  const actions = [];
  const server = net.createServer((socket) => {
    socket.on('error', () => {});
    socket.on('data', (chunk) => {
      const request = JSON.parse(chunk.toString());
      actions.push(request.action);
      if (request.action === 'stop' && request.checkout === f.root) {
        socket.end('{"status":"stopping","owner":true}\n');
        server.close();
      } else socket.end('{"status":"failed"}\n');
    });
  });
  await new Promise((resolve) => server.listen(location.socket, resolve));
  fs.chmodSync(location.socket, 0o600);
  t.after(() => new Promise((resolve) => server.close(resolve)));
  assert.equal((await runLocalDev('stop', { checkout: f.root, repository: f.repository })).status, 'stopped');
  assert.deepEqual(actions, ['stop']);
});

test('owner can stop a paused API independently of health probes', { timeout: 20000 }, async (t) => {
  const f = await fixture(t);
  let child;
  const launch = f.options.launch;
  f.options.launch = (...args) => { child = launch(...args); return child; };
  assert.equal((await f.start()).status, 'running');
  child.kill('SIGSTOP'); // Only the synthetic child retained by this fixture.
  const result = await runLocalDev('stop', { checkout: f.root, repository: f.repository });
  assert.equal(result.status, 'stopped');
  await f.finished();
  assert.equal(child.exitCode !== null || child.signalCode !== null, true);
});

test('status preserves ownership when both API health probes time out', async (t) => {
  const f = await fixture(t);
  let child;
  const launch = f.options.launch;
  f.options.launch = (...args) => { child = launch(...args); return child; };
  assert.equal((await f.start()).status, 'running');
  child.kill('SIGSTOP');
  let result;
  try { result = await runLocalDev('status', { checkout: f.root, repository: f.repository }); }
  finally { child.kill('SIGCONT'); }
  assert.deepEqual(result, { status: 'running', owner: true, healthy: false, ready: false });
});

test('occupied port never builds or kills another service', async (t) => {
  const f = await fixture(t);
  const other = net.createServer();
  await new Promise((resolve) => other.listen(f.port, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => other.close(resolve)));
  assert.equal((await f.start()).status, 'port_busy');
  await f.finished();
  assert.equal(f.calls.builds + f.calls.launches, 0);
  assert.equal(other.listening, true);
});

test('abort during build cleans control socket without launching', async (t) => {
  const f = await fixture(t);
  f.options.build = async (_checkout, _binary, signal) => {
    f.controller.abort();
    signal.throwIfAborted();
  };
  assert.equal((await f.start()).status, 'cancelled');
  await f.finished();
  assert.equal(f.calls.launches, 0);
  assert.equal((await control(f.repository, 'status', f.root)).status, 'stopped');
});

test('readiness failure terminates only started child and cleans socket', async (t) => {
  const f = await fixture(t, { readinessMs: 100 });
  f.options.build = async (_checkout, binary) => fs.writeFileSync(binary, 'setInterval(() => {}, 1000);');
  let child;
  f.options.launch = (binary, env) => { child = spawn(process.execPath, [binary], { env, stdio: 'ignore' }); return child; };
  assert.equal((await f.start()).status, 'start_failed');
  await f.finished();
  assert.equal(child.exitCode !== null || child.signalCode !== null, true);
  assert.equal((await control(f.repository, 'status', f.root)).status, 'stopped');
});

test('stale socket is reported, never removed or reused automatically', async (t) => {
  const f = await fixture(t);
  const location = controlLocation(f.repository, true);
  const child = spawn(process.execPath, ['-e', `const fs = require('node:fs'); const net = require('node:net');
net.createServer().listen(process.argv[1], () => { fs.chmodSync(process.argv[1], 0o600); process.send('ready'); });`, location.socket],
  { env: {}, stdio: ['ignore', 'ignore', 'ignore', 'ipc'] });
  t.after(() => child.kill('SIGKILL'));
  await new Promise((resolve, reject) => { child.once('message', resolve); child.once('error', reject); });
  const exited = new Promise((resolve) => child.once('exit', resolve));
  child.kill('SIGKILL');
  await exited;
  assert.equal((await runLocalDev('start', { checkout: f.root, repository: f.repository, launch: () => { throw new Error('must not launch'); } })).status, 'stale_state');
  assert.equal(fs.lstatSync(location.socket).isSocket(), true);
});

test('private state directory rejects symlinks and unsafe permissions', async (t) => {
  const f = await fixture(t);
  const directory = path.join(f.root, '.git', 'chit-local-dev');
  fs.symlinkSync(os.tmpdir(), directory);
  assert.throws(() => controlLocation(f.repository, true));
  fs.unlinkSync(directory);
  fs.mkdirSync(directory, { mode: 0o777 }); fs.chmodSync(directory, 0o777);
  assert.throws(() => controlLocation(f.repository));
});

test('health on an unrelated process cannot count as readiness', async (t) => {
  const server = http.createServer((_request, response) => { response.setHeader('X-Chit-Local-Instance', 'other-instance'); response.end('ok'); });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  assert.equal(await probe(server.address().port, '/health', 'expected-instance'), false);
  assert.equal(await probe(server.address().port, '/health', 'other-instance'), true);
});

test('build environment has no inherited app secrets or node/go injection flags', () => {
  const env = minimalBuildEnvironment();
  assert.equal(Object.keys(env).every((key) => ['CGO_ENABLED', 'GOTOOLCHAIN', 'PATH', 'HOME', 'TMPDIR', 'LANG'].includes(key)), true);
  assert.equal(env.CGO_ENABLED, '0');
});
