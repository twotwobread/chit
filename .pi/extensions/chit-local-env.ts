import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { withFileMutationQueue } from "@earendil-works/pi-coding-agent";
import { StringEnum } from "@earendil-works/pi-ai";
import { Type } from "typebox";
import { fileURLToPath } from "node:url";
import { createPiLocalEnvHandler } from "../../scripts/local-env-pi.mjs";

// Explicitly trusted Chit capability, not a guardrails policy override.
// Registration alone never reads configuration files or calls GCP.
export default function (pi: ExtensionAPI) {
  const shutdown = new AbortController();
  const execute = createPiLocalEnvHandler({
    checkoutRoot: fileURLToPath(new URL("../../", import.meta.url)),
    mutationQueue: withFileMutationQueue,
  });
  pi.on("session_shutdown", () => shutdown.abort());
  pi.registerTool({
    name: "chit_local_env",
    label: "Chit 로컬 환경 설정",
    description: "사용자 UI 승인 후 Chit 공유 root 설정을 check/plan/apply합니다. 비밀값은 반환하지 않고 고정된 4개 키의 상태와 계획/결과만 반환합니다. 임의 경로·명령·값 입력은 없습니다.",
    promptSnippet: "Chit 로컬 설정의 상태 확인·계획·반영 (사용자 승인, 비밀값 비노출)",
    promptGuidelines: [
      "chit_local_env 사용 전 i-um-local-env 스킬을 읽고 변수 의미는 .env.example과 코드로 판단한다. 실제 원문을 read/bash로 읽지 않는다.",
      "chit_local_env의 apply는 최신 상태·단독 변경 담당과 계획에 대한 사용자 UI 승인이 필요하다. 거절·취소·UI 미지원 시 다른 실행 경로로 우회하거나 자동 재시도하지 않는다.",
    ],
    exposure: "model-only",
    executionMode: "sequential",
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: true },
    parameters: Type.Object({
      action: StringEnum(["check", "plan", "apply"] as const),
    }, { additionalProperties: false }),
    async execute(_id, params, signal, _onUpdate, ctx) {
      const abort = AbortSignal.any([shutdown.signal, ...(signal ? [signal] : []), ...(ctx.signal ? [ctx.signal] : [])]);
      const response = await execute(params, ctx, abort);
      return {
        content: [{ type: "text", text: response.content[0].text }],
        details: response.details,
        isError: response.isError,
      };
    },
  });
}
