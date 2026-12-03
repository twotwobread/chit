import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { execFileSync, spawn } from 'node:child_process';

// CLI entry and real Git discovery against a temporary repository only.
// The installed Expo package is replaced by a tiny fake CLI in this fixture.
test('public mobile entry resolves shared fixture, forwards args and OS signals without real Expo', { timeout: 15000 }, async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'chit-mobile-cli-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const scripts = fileURLToPath(new URL('.', import.meta.url));
  fs.mkdirSync(path.join(root, 'scripts'));
  for (const name of ['mobile-dev.mjs', 'mobile-dev-config.mjs', 'local-env.mjs', 'local-env-core.mjs', 'local-env-config.mjs']) fs.copyFileSync(path.join(scripts, name), path.join(root, 'scripts', name));
  const packageRoot = path.join(root, 'apps/mobile/node_modules/expo');
  fs.mkdirSync(path.join(packageRoot, 'bin'), { recursive: true });
  fs.writeFileSync(path.join(root, 'apps/mobile/package.json'), '{"name":"synthetic-mobile"}');
  fs.writeFileSync(path.join(packageRoot, 'package.json'), '{"name":"expo","version":"0.0.0"}');
  fs.writeFileSync(path.join(packageRoot, 'bin/cli'), `
const ok = process.cwd().endsWith('/apps/mobile') && JSON.stringify(process.argv.slice(2)) === JSON.stringify(['start','--clear','--port=8083']) &&
 process.env.EXPO_PUBLIC_API_BASE_URL === 'http://10.0.2.2:8080' && process.env.EXPO_PUBLIC_AUTH_DEV_MODE === 'true' &&
 process.env.EXPO_NO_DOTENV === '1' && !process.env.OPENAI_API_KEY && !process.env.AUTH_TOKEN_SECRET &&
 !process.env.EXPO_PUBLIC_UNLISTED && !process.env.GOOGLE_MAPS_API_KEY && !process.env.EXPO_PUBLIC_GOOGLE_MAPS_ANDROID_API_KEY && !process.env.NODE_OPTIONS;
if (!ok) process.exit(3);
console.log('FAKE_READY');
setTimeout(() => process.exit(2), 3000);
`);
  execFileSync('git', ['init', '--quiet', root], { env: { PATH: process.env.PATH, HOME: root }, stdio: 'pipe' });
  const target = path.join(root, '.env');
  fs.writeFileSync(target, 'EXPO_PUBLIC_API_BASE_URL=http://localhost:8080\nEXPO_PUBLIC_AUTH_DEV_MODE=true\nOPENAI_API_KEY=synthetic-secret\nGOOGLE_MAPS_API_KEY=synthetic-server\n', { mode: 0o600 });
  const before = fs.readFileSync(target);
  const child = spawn(process.execPath, [path.join(root, 'scripts/mobile-dev.mjs'), '--clear', '--port=8083'], {
    cwd: root, env: { PATH: process.env.PATH, HOME: root, EXPO_PUBLIC_API_BASE_URL: 'http://10.0.2.2:8080', EXPO_PUBLIC_UNLISTED: 'synthetic-secret', OPENAI_API_KEY: 'synthetic-parent', AUTH_TOKEN_SECRET: 'synthetic-parent', EXPO_NO_DOTENV: '0', NODE_OPTIONS: '--trace-warnings' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(() => child.kill('SIGKILL'));
  let stdout = '', stderr = '', signalled = false;
  child.stdout.on('data', (chunk) => {
    stdout += chunk.toString();
    if (!signalled && stdout.includes('FAKE_READY')) { signalled = true; child.kill('SIGTERM'); }
  });
  child.stderr.on('data', (chunk) => { stderr += chunk.toString(); });
  const code = await new Promise((resolve, reject) => { child.once('error', reject); child.once('close', resolve); });
  assert.equal(code, 143);
  assert.equal(signalled, true);
  assert.equal(stdout.includes('synthetic-'), false);
  assert.equal(stderr.length, 0);
  assert.equal(fs.readFileSync(target).equals(before), true);
});
