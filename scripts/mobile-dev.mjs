#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resolveRepository } from './local-env.mjs';
import { openLocalDocument } from './local-env-core.mjs';
import { mobileArguments, mobileEnvironment, publicMobileFailure } from './mobile-dev-config.mjs';

const CHECKOUT = fileURLToPath(new URL('../', import.meta.url)).replace(/\/$/, '');
const HELP = `사용법: pnpm dev:mobile [Expo start 옵션] (사용자 터미널 전용)
공유 root 설정의 명시적인 모바일 공개 키만 로드합니다. 앱 dotenv 자동 로딩은 비활성화됩니다.
지원: --clear/-c, --port/-p, --host/-m (lan|localhost|tunnel), --scheme, --max-workers,
--dev-client/-d, --go/-g, --android/-a, --ios/-i, --web/-w, --offline,
--lan, --localhost, --tunnel, --no-dev, --minify, --https, --reset-cache, --help/-h.
다른 프로젝트 경로/명령/개인 서명키 경로는 지원하지 않습니다. 네이티브 빌드/배포하지 않습니다.
에이전트의 실제 공유 설정 접근을 승인하는 명령이 아닙니다.`;

function installedExpo(checkout) {
  return createRequire(path.join(checkout, 'apps/mobile/package.json')).resolve('expo/bin/cli');
}
function runChild(executable, args, options, { spawnChild, signals, output, killAfterMs }) {
  return new Promise((resolve) => {
    let child, timer, failed = false, done = false, stopping = false;
    const handlers = new Map();
    const finish = (code, signal) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      for (const [name, handler] of handlers) signals.off(name, handler);
      if (failed) output(publicMobileFailure());
      const signalNumber = os.constants.signals[signal];
      resolve(failed ? 1 : Number.isInteger(code) ? code : signalNumber ? 128 + signalNumber : 1);
    };
    for (const name of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
      const handler = () => {
        if (stopping || done) return;
        stopping = true;
        try { child?.kill(name); } catch { /* never reflect process errors */ }
        timer = setTimeout(() => {
          if (child && child.exitCode === null && child.signalCode === null) {
            try { child.kill('SIGKILL'); } catch { /* retained child only */ }
          }
        }, killAfterMs);
      };
      handlers.set(name, handler);
      signals.on(name, handler);
    }
    try {
      child = spawnChild(executable, args, options);
      child.once('error', () => { failed = true; });
      child.once('close', finish);
    } catch { failed = true; finish(1); }
  });
}

// Dependencies are test seams for synthetic fixtures, not command-line options.
export async function runMobileDev(argv, {
  checkout = CHECKOUT, cwd = process.cwd(), inherited = process.env,
  resolve = resolveRepository, open = openLocalDocument, resolveExpo = installedExpo,
  spawnChild = spawn, signals = process, output = (line) => console.error(line), killAfterMs = 5000,
} = {}) {
  try {
    const args = mobileArguments(argv);
    if (args.includes('--help') || args.includes('-h')) { output(HELP); return 0; }
    if (fs.realpathSync(cwd) !== fs.realpathSync(checkout)) throw new Error('context');
    const settings = open(resolve({ cwd: checkout }));
    const env = mobileEnvironment(settings.document.values, inherited);
    const executable = resolveExpo(checkout);
    settings.verify();
    return await runChild(process.execPath, [executable, 'start', ...args], {
      cwd: path.join(checkout, 'apps/mobile'), env, shell: false, stdio: 'inherit',
    }, { spawnChild, signals, output, killAfterMs });
  } catch (error) { output(publicMobileFailure(error)); return 1; }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  process.exitCode = await runMobileDev(process.argv.slice(2));
}
