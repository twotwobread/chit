import * as fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import net from 'node:net';
import http from 'node:http';
import { randomBytes } from 'node:crypto';
import { fork, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { openLocalDocument } from './local-env-core.mjs';
import { apiEnvironment, failDev, publicDevFailure, safeDevResult } from './local-dev-config.mjs';

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
function active(signal) { if (signal?.aborted) failDev('cancelled'); }
function privateDirectory(directory) {
  const stat = fs.lstatSync(directory);
  if (!stat.isDirectory() || fs.realpathSync(directory) !== directory || stat.uid !== process.getuid() || (stat.mode & 0o077)) failDev('blocked');
}
export function controlLocation(repository, create = false) {
  if (process.platform !== 'linux') failDev('blocked');
  const rootStat = fs.lstatSync(repository.root);
  if (!rootStat.isDirectory() || fs.realpathSync(repository.root) !== repository.root || rootStat.uid !== process.getuid() || (rootStat.mode & 0o022)) failDev('blocked');
  const git = path.join(repository.root, '.git');
  const stat = fs.lstatSync(git);
  if (!stat.isDirectory() || fs.realpathSync(git) !== git || stat.uid !== process.getuid() || (stat.mode & 0o022)) failDev('blocked');
  const directory = path.join(git, 'chit-local-dev');
  if (create) {
    try { fs.mkdirSync(directory, { mode: 0o700 }); } catch (error) { if (error.code !== 'EEXIST') throw error; }
  }
  try { privateDirectory(directory); } catch (error) {
    if (!create && error.code === 'ENOENT') return null;
    throw error;
  }
  const socket = path.join(directory, 'control.sock');
  if (Buffer.byteLength(socket) >= 104) failDev('blocked');
  try {
    const entry = fs.lstatSync(socket);
    if (!entry.isSocket() || entry.uid !== process.getuid() || entry.nlink !== 1 || (entry.mode & 0o077)) failDev('blocked');
  } catch (error) { if (error.code !== 'ENOENT') throw error; }
  return { directory, socket };
}
export function minimalBuildEnvironment() {
  const env = { CGO_ENABLED: '0', GOTOOLCHAIN: 'local' };
  for (const key of ['PATH', 'HOME', 'TMPDIR', 'LANG']) if (process.env[key]) env[key] = process.env[key];
  return env;
}
export async function probe(port, route, instance) {
  return new Promise((resolve) => {
    let finished = false;
    const finish = (ok) => { if (!finished) { finished = true; clearTimeout(timer); resolve(ok); } };
    const request = http.get({ host: '127.0.0.1', port, path: route, agent: false }, (response) => {
      const ok = response.statusCode === 200 && typeof instance === 'string' && response.headers['x-chit-local-instance'] === instance;
      response.destroy(); // Never collect/forward response bodies or headers.
      finish(ok);
    });
    const timer = setTimeout(() => { request.destroy(); finish(false); }, 1500);
    request.on('error', () => finish(false));
  });
}
export async function freePort(port) {
  await new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', () => reject(new Error('port')));
    server.listen(port, '127.0.0.1', () => server.close(resolve));
  }).catch(() => failDev('port_busy'));
}
export async function control(repository, action, checkout) {
  const location = controlLocation(repository);
  if (!location) return { status: 'stopped' };
  return new Promise((resolve) => {
    const socket = net.createConnection(location.socket);
    let data = '', done = false;
    const finish = (result) => { if (!done) { done = true; socket.destroy(); resolve(safeDevResult(result)); } };
    socket.setTimeout(2500, () => finish({ status: 'failed' }));
    socket.on('connect', () => socket.write(JSON.stringify({ action, checkout }) + '\n'));
    socket.on('error', (error) => finish({ status: error.code === 'ENOENT' ? 'stopped' : error.code === 'ECONNREFUSED' ? 'stale_state' : 'failed' }));
    socket.on('data', (chunk) => {
      data += chunk.toString();
      if (data.length > 2048) return finish({ status: 'failed' });
      if (data.includes('\n')) {
        try { finish(JSON.parse(data.slice(0, data.indexOf('\n')))); } catch { finish({ status: 'failed' }); }
      }
    });
    socket.on('end', () => finish({ status: 'failed' }));
  });
}
async function buildApi(checkout, binary, signal) {
  const installed = path.join(os.homedir(), '.local/share/mise/installs/go/1.22.5/bin/go');
  const go = fs.existsSync(installed) ? installed : 'go';
  try {
    const child = spawn(go, ['build', '-buildvcs=false', '-o', binary, './cmd/api'], {
      cwd: path.join(checkout, 'apps/api'), env: minimalBuildEnvironment(), shell: false,
      signal, timeout: 90000, stdio: 'ignore',
    });
    const succeeded = await new Promise((resolve) => {
      let failed = false;
      child.once('error', () => { failed = true; });
      child.once('close', (code) => resolve(code === 0 && !failed));
    });
    active(signal);
    if (!succeeded) failDev('build_failed');
  } catch { active(signal); failDev('build_failed'); }
}
async function stopChild(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  child.kill('SIGTERM');
  for (let i = 0; i < 60; i++) {
    if (child.exitCode !== null || child.signalCode !== null) return;
    await delay(100);
  }
  child.kill('SIGKILL'); // Child handle only, never a PID read from disk.
  for (let i = 0; i < 20 && child.exitCode === null && child.signalCode === null; i++) await delay(50);
}

// Injectable dependencies are synthetic-test seams, never CLI/tool arguments.
export async function serveLocalDev({ repository, checkout, signal, report = () => {}, build = buildApi,
  launch = (binary, env) => spawn(binary, [], { cwd: checkout, env, shell: false, stdio: 'ignore' }),
  readinessMs = 20000 }) {
  const shutdown = new AbortController();
  const combined = signal ? AbortSignal.any([signal, shutdown.signal]) : shutdown.signal;
  let child, buildDirectory, server, listening = false, reported = false, status = 'starting', port;
  const instance = randomBytes(16).toString('hex'); // Startup identity, not an API credential.
  const publish = (value) => { if (!reported) { reported = true; report(safeDevResult(value)); } };
  try {
    active(combined);
    const location = controlLocation(repository, true);
    server = net.createServer((socket) => {
      let input = '', handled = false;
      socket.on('error', () => {});
      socket.setTimeout(2500, () => socket.destroy());
      socket.on('data', async (chunk) => {
        if (handled) return;
        input += chunk.toString();
        if (input.length > 2048) { handled = true; socket.destroy(); return; }
        if (!input.includes('\n')) return;
        handled = true;
        try {
          const request = JSON.parse(input.slice(0, input.indexOf('\n')));
          if (!request || Object.keys(request).sort().join(',') !== 'action,checkout' || !['status', 'stop'].includes(request.action)) failDev('invalid_input');
          const owner = request.checkout === checkout;
          if (request.action === 'stop') {
            socket.end(JSON.stringify({ status: owner ? 'stopping' : 'blocked', owner }) + '\n');
            if (owner) shutdown.abort();
          } else {
            // Keep both probe deadlines within the control connection deadline.
            const [healthy, ready] = status === 'running'
              ? await Promise.all([probe(port, '/health', instance), probe(port, '/ready', instance)])
              : [false, false];
            socket.end(JSON.stringify({ status, owner, healthy, ready }) + '\n');
          }
        } catch { socket.end('{"status":"failed"}\n'); }
      });
    });
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(location.socket, () => { listening = true; resolve(); });
    }).catch(() => failDev('busy'));
    server.on('error', () => shutdown.abort());
    fs.chmodSync(location.socket, 0o600);
    active(combined);
    const settings = openLocalDocument(repository);
    const config = apiEnvironment(settings.document.values);
    port = config.port;
    await freePort(port);
    buildDirectory = fs.mkdtempSync(path.join(location.directory, 'build-'));
    const binary = path.join(buildDirectory, 'api');
    await build(checkout, binary, combined);
    active(combined);
    settings.verify(); // Do not start with a stale snapshot after a long build.
    await freePort(port);
    active(combined);
    child = launch(binary, { ...config.env, CHIT_LOCAL_DEV_INSTANCE: instance });
    let exited = false;
    const exit = new Promise((resolve) => {
      child.once('error', () => { exited = true; resolve(); });
      child.once('exit', () => { exited = true; resolve(); });
    });
    const deadline = Date.now() + readinessMs;
    while (true) {
      active(combined);
      if (exited) failDev('start_failed');
      const ready = await probe(port, '/health', instance) && await probe(port, '/ready', instance);
      active(combined);
      if (exited) failDev('start_failed');
      if (ready) break;
      if (Date.now() >= deadline) failDev('start_failed');
      await delay(100);
    }
    status = 'running';
    publish({ status, owner: true, healthy: true, ready: true });
    await new Promise((resolve) => {
      const abort = () => { combined.removeEventListener('abort', abort); resolve(); };
      combined.addEventListener('abort', abort, { once: true });
      if (combined.aborted) abort();
      exit.then(abort);
    });
  } catch (error) { publish(combined.aborted ? { status: 'cancelled' } : publicDevFailure(error)); }
  finally {
    status = 'stopping';
    await stopChild(child);
    if (listening) await new Promise((resolve) => server.close(resolve));
    if (buildDirectory) fs.rmSync(buildDirectory, { recursive: true, force: true });
  }
}

async function launchDaemon(checkout, signal) {
  active(signal);
  const child = fork(fileURLToPath(new URL('./local-dev-worker.mjs', import.meta.url)), [], {
    cwd: checkout, env: minimalBuildEnvironment(), execArgv: [], detached: true,
    stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
  });
  return new Promise((resolve) => {
    let done = false;
    const finish = (result, terminate = false) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      const release = () => {
        if (child.connected) child.disconnect();
        child.unref();
        resolve(safeDevResult(result));
      };
      if (!terminate || !child.pid || child.exitCode !== null || child.signalCode !== null) { release(); return; }
      // Wait for supervisor cleanup before reporting a cancelled/failed start.
      // The group is the detached child we just created, never a persisted PID.
      let released = false;
      const ended = () => {
        if (released) return;
        released = true;
        clearTimeout(killTimer);
        release();
      };
      const killTimer = setTimeout(() => {
        if (child.exitCode === null && child.signalCode === null) {
          try { process.kill(-child.pid, 'SIGKILL'); } catch { /* already gone */ }
        }
        ended();
      }, 12000);
      child.once('exit', ended);
      child.kill('SIGTERM');
    };
    const abort = () => finish({ status: 'cancelled' }, true);
    const timer = setTimeout(() => finish({ status: 'start_failed' }, true), 120000);
    signal?.addEventListener('abort', abort, { once: true });
    child.on('message', (message) => finish(message, message?.status !== 'running'));
    child.once('error', () => finish({ status: 'start_failed' }, true));
    child.once('exit', () => finish({ status: 'start_failed' }));
    if (signal?.aborted) abort();
  });
}
export async function runLocalDev(action, { checkout, repository, signal, launch = launchDaemon }) {
  if (!['start', 'status', 'stop'].includes(action)) return { status: 'invalid_input' };
  try {
    active(signal);
    if (action !== 'stop') {
      const current = await control(repository, 'status', checkout);
      active(signal);
      if (action === 'status') return current;
      if (current.status !== 'stopped') return current.status === 'running' && current.owner ? current : { status: current.status === 'stale_state' ? 'stale_state' : 'busy' };
      return safeDevResult(await launch(checkout, signal));
    }
    // The supervisor checks checkout ownership. Never gate termination on
    // HTTP availability: a paused or wedged API must still be stoppable.
    const response = await control(repository, 'stop', checkout);
    if (response.status !== 'stopping') return response;
    // Cancellation never reverses an already requested graceful stop.
    for (let i = 0; i < 90; i++) {
      const state = await control(repository, 'status', checkout);
      if (state.status === 'stopped') return state;
      await delay(100);
    }
    return { status: 'stopping' };
  } catch (error) { return signal?.aborted ? { status: 'cancelled' } : publicDevFailure(error); }
}
