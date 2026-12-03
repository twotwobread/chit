import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { execFileSync, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { pathToFileURL, fileURLToPath } from 'node:url';

// Full process test with a tiny synthetic Go API and a synthetic settings file.
// Never uses the project's actual configuration, API, DB, MinIO or cloud.
test('public CLI starts detached fixed API with file settings, then another CLI stops it', { timeout: 120000 }, async (t) => {
  const go = path.join(os.homedir(), '.local/share/mise/installs/go/1.22.5/bin/go');
  try { execFileSync(fs.existsSync(go) ? go : 'go', ['version'], { stdio: 'pipe' }); }
  catch { t.skip('Go unavailable for synthetic process smoke'); return; }
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'chit-dev-proc-'));
  const source = fileURLToPath(new URL('.', import.meta.url));
  fs.mkdirSync(path.join(root, 'scripts'));
  fs.mkdirSync(path.join(root, 'apps/api/cmd/api'), { recursive: true });
  for (const name of ['local-dev.mjs', 'local-dev-runtime.mjs', 'local-dev-worker.mjs', 'local-dev-config.mjs', 'local-env.mjs', 'local-env-core.mjs', 'local-env-config.mjs']) fs.copyFileSync(path.join(source, name), path.join(root, 'scripts', name));
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')));
  execFileSync('git', ['init', '--quiet', root], { env, stdio: 'pipe' });
  fs.chmodSync(path.join(root, '.git'), 0o700);
  const runtime = await import(pathToFileURL(path.join(root, 'scripts/local-dev-runtime.mjs')));
  const repository = { root, target: path.join(root, '.env') };
  t.after(async () => {
    await runtime.runLocalDev('stop', { checkout: root, repository });
    fs.rmSync(root, { recursive: true, force: true });
  });
  const reserve = net.createServer();
  await new Promise((resolve) => reserve.listen(0, '127.0.0.1', resolve));
  const port = reserve.address().port;
  await new Promise((resolve) => reserve.close(resolve));
  fs.writeFileSync(path.join(root, 'apps/api/go.mod'), 'module fixture\ngo 1.22\n');
  fs.writeFileSync(path.join(root, 'apps/api/cmd/api/main.go'), `package main
import ("net/http"; "os")
func main() {
 if os.Getenv("AUTH_TOKEN_SECRET") != "synthetic-signature" || os.Getenv("NODE_OPTIONS") != "" || os.Getenv("API_LISTEN_HOST") != "127.0.0.1" { os.Exit(1) }
 http.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
  w.Header().Set("X-Chit-Local-Instance", os.Getenv("CHIT_LOCAL_DEV_INSTANCE"))
  if r.URL.Path == "/ready" && os.Getenv("OPENAI_API_KEY") == "synthetic-not-ready" { w.WriteHeader(503); return }
  w.WriteHeader(200)
 })
 if http.ListenAndServe(os.Getenv("API_LISTEN_HOST")+":"+os.Getenv("PORT"), nil) != nil { os.Exit(1) }
}
`);
  fs.writeFileSync(repository.target, `DATABASE_URL=postgres://fixture:fixture@127.0.0.1:5432/fixture
AUTH_TOKEN_SECRET=synthetic-signature
OBJECT_STORAGE_PROVIDER=minio
OBJECT_STORAGE_BUCKET=fixture
OBJECT_STORAGE_ENDPOINT=http://127.0.0.1:9000
OBJECT_STORAGE_ACCESS_KEY=synthetic-access
OBJECT_STORAGE_SECRET_KEY=synthetic-secret
NODE_OPTIONS=--inspect
PORT=${port}
`, { mode: 0o600 });
  const before = fs.readFileSync(repository.target);
  const cli = async (action) => {
    const output = await promisify(execFile)(process.execPath, [path.join(root, 'scripts/local-dev.mjs'), action], { cwd: root, env, timeout: 110000 })
      .catch((error) => ({ stdout: error.stdout ?? '', stderr: error.stderr ?? '' }));
    assert.equal(output.stderr, '');
    assert.equal(output.stdout.includes('synthetic'), false);
    return JSON.parse(output.stdout);
  };
  assert.equal((await cli('start')).status, 'running');
  assert.equal(fs.readFileSync(repository.target).equals(before), true);
  assert.equal((await cli('status')).ready, true);
  assert.equal((await cli('start')).status, 'running');
  assert.equal((await cli('stop')).status, 'stopped');
  assert.equal((await cli('status')).status, 'stopped');

  // A cancelled start must wait for its supervisor cleanup, not leave an API behind.
  fs.appendFileSync(repository.target, 'OPENAI_API_KEY=synthetic-not-ready\n');
  const controller = new AbortController();
  const pending = runtime.runLocalDev('start', { checkout: root, repository, signal: controller.signal });
  let starting = false;
  for (let i = 0; i < 200; i++) {
    if ((await runtime.control(repository, 'status', root)).status === 'starting') { starting = true; break; }
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  controller.abort();
  assert.equal((await pending).status, 'cancelled');
  assert.equal(starting, true);
  assert.equal((await cli('status')).status, 'stopped');

  fs.appendFileSync(path.join(root, 'apps/api/cmd/api/main.go'), '\nsynthetic-invalid-source\n');
  assert.equal((await cli('start')).status, 'build_failed');
  assert.equal((await cli('status')).status, 'stopped');
});
