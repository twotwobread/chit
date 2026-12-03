import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { EventEmitter } from 'node:events';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { runMobileDev } from './mobile-dev.mjs';

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'chit-mobile-'));
  fs.mkdirSync(path.join(root, 'apps/mobile'), { recursive: true });
  const target = path.join(root, 'settings.fixture');
  fs.writeFileSync(target, 'EXPO_PUBLIC_API_BASE_URL=http://localhost:8080\nEXPO_PUBLIC_AUTH_DEV_MODE=true\nOPENAI_API_KEY=synthetic-private\nGOOGLE_MAPS_API_KEY=synthetic-server\n', { mode: 0o600 });
  const cli = path.join(root, 'fake-expo.cjs');
  fs.writeFileSync(cli, 'process.exit(0);');
  const signals = new EventEmitter();
  const output = [];
  const options = { checkout: root, cwd: root, inherited: {}, signals, output: (line) => output.push(line),
    resolve: () => ({ root, target }), resolveExpo: () => cli,
  };
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return { root, target, cli, signals, output, options };
}

test('fixed Expo child gets selected settings/cwd/argv and inherits terminal IO, never file/server values', async (t) => {
  const f = fixture(t);
  const before = fs.readFileSync(f.target);
  let spawned = false;
  f.options.spawnChild = (executable, args, options) => {
    spawned = true;
    assert.equal(executable, process.execPath);
    assert.deepEqual(args, [f.cli, 'start', '--clear', '--port', '8083']);
    assert.equal(options.cwd, path.join(f.root, 'apps/mobile'));
    assert.equal(options.shell, false);
    assert.equal(options.stdio, 'inherit');
    assert.equal(options.env.EXPO_NO_DOTENV, '1');
    assert.equal(options.env.OPENAI_API_KEY, undefined);
    assert.equal(options.env.EXPO_PUBLIC_GOOGLE_MAPS_ANDROID_API_KEY, undefined);
    return spawn(executable, args, { ...options, stdio: 'ignore' });
  };
  assert.equal(await runMobileDev(['--clear', '--port', '8083'], f.options), 0);
  assert.equal(spawned, true);
  assert.equal(fs.readFileSync(f.target).equals(before), true);
  assert.deepEqual(f.output, []);
  assert.deepEqual(f.signals.eventNames(), []);
});

test('invalid args, help, and wrong checkout never read shared settings', async (t) => {
  const f = fixture(t);
  f.options.resolve = () => { throw new Error('must-not-resolve'); };
  assert.equal(await runMobileDev(['--private-key-path', 'synthetic-secret'], f.options), 1);
  assert.equal(await runMobileDev(['../other'], f.options), 1);
  assert.equal(await runMobileDev(['--help'], f.options), 0);
  assert.equal(await runMobileDev([], { ...f.options, cwd: os.tmpdir() }), 1);
  assert.equal(f.output.join('').includes('synthetic-secret'), false);
});

test('missing document, unsafe syntax, changed snapshot and missing required key refuse spawning', async (t) => {
  const f = fixture(t);
  let spawns = 0;
  f.options.spawnChild = () => { spawns++; throw new Error('synthetic-secret'); };
  fs.unlinkSync(f.target);
  assert.equal(await runMobileDev([], f.options), 1);
  fs.writeFileSync(f.target, 'EXPO_PUBLIC_API_BASE_URL=$(synthetic-secret)\n', { mode: 0o600 });
  assert.equal(await runMobileDev([], f.options), 1);
  fs.writeFileSync(f.target, 'OPENAI_API_KEY=synthetic-secret\n');
  assert.equal(await runMobileDev([], f.options), 1);
  fs.writeFileSync(f.target, 'EXPO_PUBLIC_API_BASE_URL=http://localhost:8080\n');
  f.options.resolveExpo = () => { fs.appendFileSync(f.target, '# changed\n'); return f.cli; };
  assert.equal(await runMobileDev([], f.options), 1);
  assert.equal(spawns, 0);
  assert.equal(f.output.join('').includes('synthetic-secret'), false);
});

test('spawn failures and thrown setup errors are generic; child exit codes propagate', async (t) => {
  const f = fixture(t);
  f.options.spawnChild = () => { throw new Error('synthetic-secret'); };
  assert.equal(await runMobileDev([], f.options), 1);
  assert.deepEqual(f.signals.eventNames(), []);
  f.options.spawnChild = () => spawn('/synthetic-nonexistent-expo', [], { stdio: 'ignore' });
  assert.equal(await runMobileDev([], f.options), 1);
  assert.equal(f.output.join('').includes('synthetic-secret'), false);
  assert.equal(f.output.join('').includes('/synthetic-nonexistent'), false);
  fs.writeFileSync(f.cli, 'process.exit(7);');
  f.options.spawnChild = (exe, args, opts) => spawn(exe, args, { ...opts, stdio: 'ignore' });
  assert.equal(await runMobileDev([], f.options), 7);
});

test('SIGINT/SIGTERM/SIGHUP forward to retained fake Expo child and listeners are removed', async (t) => {
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
    const f = fixture(t);
    fs.writeFileSync(f.cli, "process.send('ready'); setInterval(() => {}, 1000);");
    f.options.spawnChild = (exe, args, opts) => {
      const child = spawn(exe, args, { ...opts, stdio: ['ignore', 'ignore', 'ignore', 'ipc'] });
      child.once('message', () => f.signals.emit(signal));
      return child;
    };
    assert.equal(await runMobileDev([], f.options), 128 + os.constants.signals[signal]);
    assert.deepEqual(f.signals.eventNames(), []);
  }
});

test('unresponsive fake Expo child has bounded shutdown without killing unrelated processes', async (t) => {
  const f = fixture(t);
  fs.writeFileSync(f.cli, "process.on('SIGTERM', () => {}); process.send('ready'); setInterval(() => {}, 1000);");
  f.options.killAfterMs = 100;
  f.options.spawnChild = (exe, args, opts) => {
    const child = spawn(exe, args, { ...opts, stdio: ['ignore', 'ignore', 'ignore', 'ipc'] });
    child.once('message', () => f.signals.emit('SIGTERM'));
    return child;
  };
  assert.equal(await runMobileDev([], f.options), 137);
  assert.deepEqual(f.signals.eventNames(), []);
});

test('installed Expo dotenv loader cannot import app env files into the sanitized fake child', async (t) => {
  const f = fixture(t);
  const require = createRequire(new URL('../apps/mobile/package.json', import.meta.url));
  const expoRequire = createRequire(require.resolve('expo/bin/cli'));
  const cliRequire = createRequire(expoRequire.resolve('@expo/cli'));
  const envModule = cliRequire.resolve('@expo/env');
  for (const name of ['.env', '.env.local', '.env.development', '.env.development.local']) fs.writeFileSync(path.join(f.root, 'apps/mobile', name), 'EXPO_PUBLIC_UNLISTED=synthetic-private\nEXPO_PUBLIC_GOOGLE_MAPS_ANDROID_API_KEY=synthetic-bypass\nOPENAI_API_KEY=synthetic-private\n');
  f.options.inherited = { EXPO_NO_DOTENV: '0', EXPO_PUBLIC_UNLISTED: 'synthetic-parent', OPENAI_API_KEY: 'synthetic-parent', EXPO_PUBLIC_API_BASE_URL: 'http://10.0.2.2:8080' };
  fs.writeFileSync(f.cli, `const loader = require(${JSON.stringify(envModule)});
const fs = require('node:fs');
const readFileSync = fs.readFileSync;
fs.readFileSync = function(file, ...args) {
 if (String(file).startsWith(process.cwd() + '/.env')) throw new Error('fixture dotenv must not be read');
 return readFileSync.call(this, file, ...args);
};
loader.load(process.cwd());
loader.load(process.cwd(), { force: true });
const ok = !loader.isEnabled() && process.env.EXPO_NO_DOTENV === '1' && process.env.EXPO_PUBLIC_API_BASE_URL === 'http://10.0.2.2:8080' && !process.env.EXPO_PUBLIC_UNLISTED && !process.env.OPENAI_API_KEY && !process.env.EXPO_PUBLIC_GOOGLE_MAPS_ANDROID_API_KEY;
process.exit(ok ? 0 : 1);
`);
  f.options.spawnChild = (exe, args, opts) => spawn(exe, args, { ...opts, stdio: 'ignore' });
  assert.equal(await runMobileDev([], f.options), 0);
});
