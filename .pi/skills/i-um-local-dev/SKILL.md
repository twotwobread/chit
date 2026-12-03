---
name: i-um-local-dev
description: Chit 로컬 API를 설정값 노출 없이 start/status/stop한다. 로컬 서버 실행·상태·종료 요청에 사용하며 등록된 chit_local_dev와 사용자 UI 승인만 이용한다.
---

<!--
GENERATED FILE. DO NOT EDIT.

Source:
.harness/skills/local-dev/SKILL.md

To modify this adapter:
edit the source file, then run:
pnpm harness:sync
-->


# 로컬 API 실행

## 경계

- 에이전트는 등록된 `chit_local_dev`만 호출한다. `.env` 원문/값/메타데이터를 일반 read/bash로 읽거나 `source`, CLI/import/custom tool로 우회하지 않는다.
- 스킬은 권한을 부여하지 않는다. 이 도구는 별도로 승인된 고정 실행 경로이며 기존 guardrails/전역 설정/MCP ACL은 변경하지 않는다.
- 매 호출 사용자 UI 승인 전 공유 설정/상태 접근을 하지 않는다. 승인에는 시간제한이 없지만 거절/취소/오류에는 중단한다. 응답 조작·자동 재시도·CLI fallback 금지.
- `start`/`stop` 전 다른 worktree와 실행 담당 및 최신 상태를 확인한다. 다른 checkout의 서버나 포트 점유 프로세스를 강제 종료하지 않는다.
- `start`는 고정 API build/실행만 허용한다. 자동 환경 변경/secret fetch/Docker/migration/배포/운영 접근은 없다.
- 실제 실행은 로컬 DB/MinIO가 이미 준비되어 있어야 한다. API/DB/MinIO는 loopback만 허용하며 휴대폰/LAN 공개 실행용이 아니다.
- 설정은 API 자식 프로세스의 허용 목록에만 전달한다. 값/원문 오류/로그를 요청하거나 반환하지 않는다. 부족하면 고정 키 이름만 보고한다.

## 공개 근거

저장소 루트 기준 공개 소스만 읽는다:
- `scripts/local-dev-config.mjs`: API 환경 allowlist, 필수 키와 loopback 검증.
- `scripts/local-dev-runtime.mjs`, `scripts/local-dev-worker.mjs`: private control socket, 고정 build/실행/health/종료.
- `scripts/local-dev-pi.mjs`, `.pi/extensions/chit-local-dev.ts`: UI 승인·고정 cwd·상태 전용 반환.
- `.env.example`, `apps/api/cmd/api/main.go`, `apps/api/internal/server/config.go`: 변수 의미.

## 절차

1. 로컬 API 작업인지, 실행 담당이 이 checkout인지 확인한다.
2. 등록 도구의 `action: status | start | stop`만 사용한다. 경로·명령·환경값·PID 인자 없음.
3. `start`는 설정을 파싱하고 고정 Go build 후 API를 loopback으로 시작한다. `running`, `healthy`, `ready`는 프로세스/DB readiness이지 외부 API 키·파일 저장 기능 성공이 아니다.
4. 이미 같은 checkout이 실행 중이면 재시작/재로드하지 않는다. 설정 변경 반영은 명시적 stop 후 start다.
5. 시작 중 취소는 새 실행을 중단한다. 시작 완료된 API는 세션 종료 후에도 유지되므로 필요 없으면 UI 승인으로 stop한다.
6. `status`/`stop`은 `.env`를 읽지 않는다. 상태 파일/소켓은 root `.git/chit-local-dev`에 공유되며 다른 checkout은 상태만 확인 가능하고 종료 불가.
7. `stale_state`, `busy`, `port_busy`, `blocked`, `failed`에는 자동 정리·kill·잠금 삭제하지 않는다. 사용자가 담당 프로세스와 상태를 확인해야 한다.

도구가 노출되지 않으면 Pi TUI reload 또는 같은 worktree의 호스트 세션 재시작으로 로드한다. 실제 도구를 가장해 CLI/import를 실행하지 않는다. 실사용 검증과 합성 테스트를 구분한다.

## 사람용 CLI

사용자가 직접 선택한 경우에만 WSL의 구현 checkout 루트에서 `pnpm local:dev start|status|stop`을 실행한다. 명령은 데이터를 내부 로드하므로 source가 필요 없으며 셸 환경을 변경하지 않는다. 에이전트 승인 거절의 우회 경로로 쓰지 않는다.

## 테스트

`node --test scripts/local-dev*.test.mjs`: 임시 fixture, 가짜 API/Go 프로세스, loopback 테스트 서버만 사용. 실제 root/DB/MinIO/GCP를 fake 승인으로 열지 않는다. 새 도구 실검증은 사용자 UI 승인과 단독 실행 담당 확인 후 별도 수행한다.
