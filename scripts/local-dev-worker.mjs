// Internal supervisor entry. The public CLI/tool never accepts a worker mode.
import * as fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolveRepository } from './local-env.mjs';
import { serveLocalDev } from './local-dev-runtime.mjs';

if (typeof process.send === 'function' && process.argv.length === 2) {
  const shutdown = new AbortController();
  let running = false;
  process.on('SIGTERM', () => shutdown.abort());
  process.on('SIGINT', () => shutdown.abort());
  process.on('disconnect', () => { if (!running) shutdown.abort(); });
  try {
    const checkout = fileURLToPath(new URL('../', import.meta.url)).replace(/\/$/, '');
    if (fs.realpathSync(process.cwd()) !== checkout) throw new Error('context');
    await serveLocalDev({ checkout, repository: resolveRepository({ cwd: checkout }), signal: shutdown.signal,
      report: (result) => {
        running = result.status === 'running';
        if (process.connected) process.send(result);
      },
    });
  } catch { if (process.connected) process.send({ status: 'failed' }); }
  finally { if (process.connected) process.disconnect(); }
}
