import * as fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createSession, createGcloudProvider, publicFailure } from './local-env-core.mjs';
import { LOCAL_ENV_CONFIG } from './local-env-config.mjs';
import { resolveRepository } from './local-env.mjs';

const ACTIONS = new Set(['check', 'plan', 'apply']);
const SOURCES = LOCAL_ENV_CONFIG.variables.filter((rule) => rule.source === 'gcp');
const CANCELLED = '승인이 완료되지 않았거나 작업이 취소되어 중단했습니다. 자동 재시도하지 마세요.';
const CONTEXT_ERROR = '신뢰된 Chit checkout의 승인 UI가 필요합니다. CLI나 다른 도구로 우회하지 마세요.';

function result(data, isError = false) {
  // Only bounded, whitelisted status data may be passed here. Never an Error,
  // session, file document, provider response, argv output, or original input.
  return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }], details: data, isError };
}
function denied() { return result({ status: 'cancelled', message: CANCELLED }, true); }
function assertActive(signal) { if (signal?.aborted) throw new Error('cancelled'); }
function fixedSource(rule) {
  return rule.source === 'random' ? 'local-random' : `${LOCAL_ENV_CONFIG.project}/${rule.secret}:latest`;
}
function safePlan(input) {
  if (!Array.isArray(input) || input.length !== LOCAL_ENV_CONFIG.variables.length) throw new Error('plan');
  return LOCAL_ENV_CONFIG.variables.map((rule, index) => {
    const entry = input[index];
    if (entry?.key !== rule.key || !['keep', rule.source === 'random' ? 'generate' : 'fetch'].includes(entry.action)) throw new Error('plan');
    if (entry.via !== undefined && (entry.via !== rule.fallback || entry.action !== 'keep')) throw new Error('plan');
    return { key: rule.key, action: entry.action, source: fixedSource(rule), ...(entry.via ? { via: rule.fallback } : {}) };
  });
}
function safeMetadata(state) {
  return {
    authenticated: state?.authenticated === true,
    sources: SOURCES.map((rule) => {
      const entry = state?.sources?.find((item) => item?.key === rule.key);
      return { key: rule.key, metadataAccessible: entry?.metadataAccessible === true, versionEnabled: entry?.versionEnabled === true, payloadAccess: 'unverified' };
    }),
  };
}
function makeProvider() {
  const installed = path.join(os.homedir(), '.local', 'google-cloud-sdk', 'bin', 'gcloud');
  return createGcloudProvider({ executable: fs.existsSync(installed) ? installed : 'gcloud' });
}

// No approval deadline: users may switch sessions before answering. Still race
// against cancellation even if the RPC host ignores the signal; a late response
// must never revive a cancelled request. Only an explicit true authorizes work.
export function confirmOnce(ctx, title, message, signal) {
  if (signal?.aborted) return Promise.resolve(false);
  return new Promise((resolve) => {
    let done = false;
    const finish = (accepted) => {
      if (done) return;
      done = true;
      signal?.removeEventListener('abort', onAbort);
      resolve(accepted === true && !signal?.aborted);
    };
    const onAbort = () => finish(false);
    signal?.addEventListener('abort', onAbort, { once: true });
    Promise.resolve().then(() => {
      if (done || signal?.aborted) return false;
      return ctx.ui.confirm(title, message, { signal });
    }).then(finish, () => finish(false));
  });
}

// Dependencies are injected only by synthetic tests. None are tool arguments.
// Loading/registration performs no file access, git invocation, or cloud call.
export function createPiLocalEnvHandler({ checkoutRoot, mutationQueue, resolve = resolveRepository, open = createSession, makeProvider: providerFactory = makeProvider }) {
  const checkout = path.resolve(checkoutRoot);
  let busy = false;
  return async function execute(params, ctx, signal) {
    if (!params || typeof params !== 'object' || Reflect.ownKeys(params).length !== 1 || !Object.hasOwn(params, 'action') || !ACTIONS.has(params.action)) {
      return result({ status: 'invalid_input', message: 'action은 check, plan, apply 중 하나만 지정하세요. 다른 인자는 허용하지 않습니다.' }, true);
    }
    const action = params.action; // snapshot before any await or other hook mutation
    if (busy) return result({ status: 'busy', message: '다른 환경 설정 요청이 진행 중입니다.' }, true);
    busy = true;
    try {
      const assertContext = () => {
        assertActive(signal);
        if (ctx.hasUI !== true || !['tui', 'rpc'].includes(ctx.mode) || ctx.isProjectTrusted?.() !== true || typeof ctx.ui?.confirm !== 'function') throw new Error('context');
        if (fs.realpathSync(ctx.cwd) !== checkout || fs.realpathSync(checkout) !== checkout) throw new Error('context');
      };
      try { assertContext(); } catch {
        return signal?.aborted ? denied() : result({ status: 'blocked', message: CONTEXT_ERROR }, true);
      }
      const repository = resolve({ cwd: checkout });
      const sameRepository = () => {
        assertContext();
        const current = resolve({ cwd: checkout });
        if (current.root !== repository.root || current.target !== repository.target || current.alias !== repository.alias) throw new Error('repository changed');
      };
      const target = JSON.stringify(repository.target);
      const scope = action === 'check'
        ? '설정 여부 확인 및 고정 GCP 프로젝트의 인증/출처 메타데이터 조회. secret payload 조회와 파일 변경은 하지 않습니다.'
        : '설정 여부와 반영 계획만 확인합니다. 이 승인으로 secret payload 조회나 파일 변경은 하지 않습니다.';
      const accepted = await confirmOnce(ctx, 'Chit 환경 설정: 읽기 승인',
        `작업: ${action}\n대상: ${target}\n${scope}\n변수 의미는 공개 예제와 코드에서 판단하고, 실제 값은 모델/로그에 반환하지 않습니다.\n일반 파일 접근 권한은 변경하지 않습니다. 이번 1회 점검을 허용할까요?\n응답 전까지 시간제한 없이 대기합니다. 중단하려면 거절하거나 작업을 취소하세요.`, signal);
      if (!accepted) return denied();
      sameRepository();
      const work = async () => {
        // Mutation queue may wait; context/signal must be checked again before read.
        sameRepository();
        const session = open(repository);
        const plan = safePlan(session.plan());
        if (action === 'plan') return result({ status: 'planned', action, target: 'repository-root/.env', plan });
        if (action === 'check') {
          const cloud = safeMetadata(await providerFactory().check({ signal }));
          sameRepository();
          session.verify();
          const ready = cloud.authenticated && cloud.sources.every((entry) => entry.metadataAccessible && entry.versionEnabled);
          return result({
            status: ready ? 'checked' : 'check_incomplete', action,
            variables: plan.map((entry) => ({ key: entry.key, status: entry.action === 'keep' ? 'configured' : 'missing', ...(entry.via ? { via: entry.via } : {}) })),
            cloud, note: '설정됨은 값의 유효성이나 실제 기능 성공을 뜻하지 않습니다.',
          }, !ready);
        }
        const lines = plan.map((entry) => `${entry.key}: ${{ keep: '유지', fetch: '가져오기', generate: '로컬 생성' }[entry.action]}${entry.via ? ` (${entry.via})` : ''} — ${entry.source}`);
        const approved = await confirmOnce(ctx, 'Chit 환경 설정: 변경 승인',
          `대상: ${target}\n${lines.join('\n')}\n\n기존 값 보존. 누락분만 반영. 공유 root를 사용하는 모든 worktree에 적용됩니다.\n다른 smoke 세션의 최신 반영 상태를 확인했고, 다른 편집기/스크립트가 작업하지 않는 단독 변경 담당임을 확인했습니까?\n위 계획의 값 조회·로컬 생성·파일 반영을 이번 1회 허용할까요?\n응답 전까지 시간제한 없이 대기합니다. 중단하려면 거절하거나 작업을 취소하세요.`, signal);
        if (!approved) return denied();
        sameRepository();
        const applied = await session.apply(providerFactory(), { signal });
        // Preserve post-rename success even if cancellation arrives after commit.
        const allowed = new Set(plan.filter((entry) => entry.action !== 'keep').map((entry) => entry.key));
        if (!Array.isArray(applied.changed) || applied.changed.some((key) => !allowed.has(key)) || typeof applied.durable !== 'boolean') throw new Error('result');
        const changed = LOCAL_ENV_CONFIG.variables.map((rule) => rule.key).filter((key) => applied.changed.includes(key));
        return result({ status: changed.length ? 'applied' : 'unchanged', action, changed, durable: applied.durable,
          note: applied.durable ? '기존 값 유지. 클라우드 변경 없음.' : '파일 교체는 완료했으나 디렉터리 동기화 미확인. 재실행 전 상태를 확인하세요.',
        }, !applied.durable);
      };
      // withFileMutationQueue canonicalizes the target (filesystem access), so
      // enter it only AFTER read consent, around the entire read-modify-write.
      if (action === 'apply') return await mutationQueue(repository.target, work);
      return await work();
    } catch (error) {
      return signal?.aborted ? denied() : result({ status: 'failed', message: publicFailure(error) }, true);
    } finally { busy = false; }
  };
}
