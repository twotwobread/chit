import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { StringEnum } from "@earendil-works/pi-ai";
import { Type } from "typebox";
import { fileURLToPath } from "node:url";
import { createPiLocalDevHandler } from "../../scripts/local-dev-pi.mjs";

export default function (pi: ExtensionAPI) {
  const shutdown = new AbortController();
  const execute = createPiLocalDevHandler({ checkoutRoot: fileURLToPath(new URL("../../", import.meta.url)) });
  pi.on("session_shutdown", () => shutdown.abort());
  pi.registerTool({
    name: "chit_local_dev",
    label: "Chit 로컬 API 실행",
    description: "사용자 UI 승인 후 고정 로컬 API를 start/status/stop합니다. 설정은 API 프로세스 내부에만 전달하고 값/원문 로그를 반환하지 않습니다. 임의 명령/경로/값 입력 없음.",
    promptSnippet: "Chit 로컬 API 시작·상태·종료 (사용자 승인, 비밀값 비노출)",
    promptGuidelines: [
      "chit_local_dev 사용 전 i-um-local-dev 스킬을 읽는다. 일반 bash/source/import로 보호 설정을 우회하지 않는다.",
      "chit_local_dev start/stop 전 다른 worktree와 실행 담당을 확인한다. UI 거절/취소/오류에 자동 재시도하거나 CLI로 우회하지 않는다.",
    ],
    exposure: "model-only",
    executionMode: "sequential",
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: true },
    parameters: Type.Object({ action: StringEnum(["start", "status", "stop"] as const) }, { additionalProperties: false }),
    async execute(_id, params, signal, _onUpdate, ctx) {
      const abort = AbortSignal.any([shutdown.signal, ...(signal ? [signal] : []), ...(ctx.signal ? [ctx.signal] : [])]);
      return execute(params, ctx, abort);
    },
  });
}
