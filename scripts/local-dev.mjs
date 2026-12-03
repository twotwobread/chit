#!/usr/bin/env node
import * as fs from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resolveRepository } from './local-env.mjs';
import { runLocalDev } from './local-dev-runtime.mjs';
import { publicDevFailure, safeDevResult } from './local-dev-config.mjs';

export async function main(args = process.argv.slice(2)) {
  if (args.length !== 1 || !['start', 'status', 'stop'].includes(args[0])) {
    console.error('사용법: pnpm local:dev start|status|stop (사용자 터미널 전용; 에이전트는 승인된 chit_local_dev만 사용)');
    return 2;
  }
  const controller = new AbortController();
  const abort = () => controller.abort();
  process.on('SIGINT', abort);
  process.on('SIGTERM', abort);
  try {
    const checkout = fileURLToPath(new URL('../', import.meta.url)).replace(/\/$/, '');
    if (fs.realpathSync(process.cwd()) !== checkout) throw new Error('cwd');
    const repository = resolveRepository({ cwd: checkout });
    const result = safeDevResult(await runLocalDev(args[0], { checkout, repository, signal: controller.signal }));
    console.log(JSON.stringify(result));
    return ['running', 'starting', 'stopping', 'stopped'].includes(result.status) ? 0 : 1;
  } catch (error) { console.log(JSON.stringify(publicDevFailure(error))); return 1; }
  finally { process.off('SIGINT', abort); process.off('SIGTERM', abort); }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = await main();
