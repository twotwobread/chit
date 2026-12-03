import * as fs from 'node:fs';
import path from 'node:path';
import { confirmOnce } from './local-env-pi.mjs';
import { resolveRepository } from './local-env.mjs';
import { runLocalDev } from './local-dev-runtime.mjs';
import { safeDevResult } from './local-dev-config.mjs';

const success = new Set(['running', 'starting', 'stopping', 'stopped']);
function result(value) {
  const data = safeDevResult(value);
  return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }], details: data, isError: !success.has(data.status) };
}
export function createPiLocalDevHandler({ checkoutRoot, resolve = resolveRepository, run = runLocalDev }) {
  const checkout = path.resolve(checkoutRoot);
  let busy = false;
  return async (params, ctx, signal) => {
    if (!params || typeof params !== 'object' || Reflect.ownKeys(params).length !== 1 || !Object.hasOwn(params, 'action') || !['start', 'status', 'stop'].includes(params.action)) return result({ status: 'invalid_input' });
    const action = params.action;
    if (busy) return result({ status: 'busy' });
    busy = true;
    try {
      const valid = () => ctx.hasUI === true && ['tui', 'rpc'].includes(ctx.mode) && ctx.isProjectTrusted?.() === true &&
        typeof ctx.ui?.confirm === 'function' && fs.realpathSync(ctx.cwd) === checkout && fs.realpathSync(checkout) === checkout;
      if (signal?.aborted) return result({ status: 'cancelled' });
      if (!valid()) return result({ status: 'blocked' });
      const scope = action === 'start'
        ? '공유 root 설정을 내부적으로 읽고 허용 키만 고정 API 프로세스에 전달합니다. 로컬 DB/MinIO만 사용하고 API는 loopback으로 실행합니다. Go 빌드와 health/readiness 확인을 수행합니다. 설정 수정/secret 조회/인프라 시작/DB migration/배포는 하지 않습니다. 다른 worktree와 실행 담당을 확인하세요. 성공한 서버는 세션 종료 후에도 유지되며 stop으로 종료합니다.'
        : action === 'stop' ? '이 checkout이 시작한 API 프로세스만 종료합니다. 다른 checkout/임의 PID는 종료하지 않습니다. 설정 파일은 읽지 않습니다.'
          : '공유 로컬 API 실행 상태와 loopback health/readiness만 확인합니다. 설정 파일은 읽지 않습니다.';
      if (!await confirmOnce(ctx, 'Chit 로컬 API: 실행 승인', `작업: ${action}\n${scope}\n값/원문 로그는 반환하지 않습니다. 이번 1회 작업을 허용할까요?\n승인 대기는 시간제한이 없습니다. 중단하려면 거절하거나 작업을 취소하세요.`, signal)) return result({ status: 'cancelled' });
      if (signal?.aborted) return result({ status: 'cancelled' });
      if (!valid()) return result({ status: 'blocked' });
      const repository = resolve({ cwd: checkout });
      return result(await run(action, { checkout, repository, signal }));
    } catch { return result({ status: signal?.aborted ? 'cancelled' : 'failed' }); }
    finally { busy = false; }
  };
}
