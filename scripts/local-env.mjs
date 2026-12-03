#!/usr/bin/env node
import * as fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
import { createInterface } from 'node:readline/promises';
import { createSession, createGcloudProvider, publicFailure } from './local-env-core.mjs';
import { LOCAL_ENV_CONFIG } from './local-env-config.mjs';

const USAGE = `Chit 로컬 환경 설정 (사용자 터미널 전용)
사용법: node scripts/local-env.mjs check|plan|apply
  check  설정 여부·GCP 인증·출처 메타데이터 상태 확인 (값 읽기 권한은 미검증)
  plan   누락 항목의 출처와 반영 계획 (클라우드 호출 없음)
  apply  계획을 다시 확인하고 대화형 승인 후 누락 항목만 반영

저장소/worktree 루트에서 실행하세요. root 설정을 공유하는 다른 세션과
변경 담당 및 최신 상태를 먼저 확인하세요. 보호 정책을 우회해 에이전트가
실행해서는 안 됩니다. --yes, 임의 경로/프로젝트/secret 옵션은 지원하지 않습니다.`;

// Read-only git discovery, not secret access. No target path override is exposed.
export function resolveRepository({ cwd, execute = execFileSync }) {
  const env = { ...process.env };
  for (const key of Object.keys(env)) if (key.startsWith('GIT_')) delete env[key];
  const git = (...args) => execute('git', ['rev-parse', ...args], {
    cwd, env, encoding: 'utf8', timeout: 5000, maxBuffer: 8192, stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
  const checkout = git('--show-toplevel');
  const common = git('--path-format=absolute', '--git-common-dir');
  if (fs.realpathSync(cwd) !== checkout || path.basename(common) !== '.git') throw new Error('repository');
  const root = path.dirname(common);
  if (fs.realpathSync(root) !== root || fs.realpathSync(common) !== common) throw new Error('repository');
  if (checkout !== root) {
    const rel = path.relative(path.join(root, '.worktrees'), checkout);
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) throw new Error('repository');
  }
  return { root, target: path.join(root, LOCAL_ENV_CONFIG.targetName), alias: checkout === root ? undefined : path.join(checkout, LOCAL_ENV_CONFIG.targetName) };
}

// Injectable orchestration is tested only with synthetic sessions/providers.
export async function runLocalEnv({ command, session, provider, confirm, output }) {
  try {
    output('대상: 공유 root 설정. 기존 값은 보존하며 원문 값은 출력하지 않습니다.');
    const plan = session.plan();
    for (const entry of plan) {
      const action = { keep: '유지', fetch: '가져오기', generate: '로컬 생성' }[entry.action];
      output(`${entry.key}: ${action}${entry.via ? ` (${entry.via} 사용)` : ''} — ${entry.source}`);
    }
    if (command === 'check') {
      const state = await provider.check();
      output(`GCP 인증: ${state.authenticated ? '활성 계정 있음' : '확인 실패 또는 없음'}`);
      for (const item of state.sources) output(`${item.key}: 출처 메타데이터 ${item.metadataAccessible ? '조회 가능' : '조회 실패'}, 최신 버전 ${item.versionEnabled ? '활성' : '비활성 또는 미확인'}, 값 읽기 권한 미검증`);
      output('설정됨은 값의 유효성이나 실제 기능 성공을 뜻하지 않습니다.');
      return state.authenticated && state.sources.every((item) => item.metadataAccessible && item.versionEnabled) ? 0 : 1;
    }
    if (command === 'plan') { output('계획만 확인했습니다. 비밀값 조회 및 파일 변경 없음.'); return 0; }
    if (command !== 'apply') throw new Error('command');
    if (!await confirm()) { output('취소했습니다. 비밀값 조회 및 파일 변경 없음.'); return 0; }
    const result = await session.apply(provider);
    output(`완료: ${result.changed.length}개 반영. 기존 값 유지. 클라우드 변경 없음.`);
    if (!result.durable) output('주의: 파일 교체는 완료했으나 디렉터리 동기화는 확인하지 못했습니다. 재실행 전 상태를 확인하세요.');
    return result.durable ? 0 : 1;
  } catch (error) { output(publicFailure(error)); return 1; }
}

export async function main(argv = process.argv.slice(2)) {
  if (argv.length === 1 && argv[0] === '--help') { console.log(USAGE); return 0; }
  if (argv.length !== 1 || !['check', 'plan', 'apply'].includes(argv[0])) { console.error(USAGE); return 1; }
  if (argv[0] === 'apply' && (!process.stdin.isTTY || !process.stdout.isTTY)) {
    console.error('apply는 사용자 대화형 터미널에서만 실행할 수 있습니다.');
    return 1;
  }
  try {
    // Use only this checkout's script; a different repository cannot select a target.
    const checkout = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
    if (fs.realpathSync(process.cwd()) !== fs.realpathSync(checkout)) throw new Error('cwd');
    const repository = resolveRepository({ cwd: checkout });
    const session = createSession(repository);
    const installed = path.join(os.homedir(), '.local', 'google-cloud-sdk', 'bin', 'gcloud');
    const executable = fs.existsSync(installed) ? installed : 'gcloud';
    return await runLocalEnv({
      command: argv[0], session, provider: createGcloudProvider({ executable }), output: (line) => console.log(line),
      confirm: async () => {
        const rl = createInterface({ input: process.stdin, output: process.stdout });
        try {
          const answer = await rl.question('다른 세션과 단독 변경 담당을 확인했고 위 계획을 적용하려면 APPLY를 입력하세요: ');
          return answer === 'APPLY';
        } finally { rl.close(); }
      },
    });
  } catch (error) { console.error(publicFailure(error)); return 1; }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) process.exitCode = await main();
