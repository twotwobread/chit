---
name: i-um-local-env
description: Chit 로컬 환경변수 설정을 값 노출 없이 준비하고 점검한다. 로컬 API 연동 키 누락, 환경 설정 계획, 안전한 설정 반영 요청에 사용한다. 승인된 chit_local_env 도구를 사용하며 보호 파일 원문 접근 권한을 부여하지 않는다.
---

<!--
GENERATED FILE. DO NOT EDIT.

Source:
.harness/skills/local-env/SKILL.md

To modify this adapter:
edit the source file, then run:
pnpm harness:sync
-->


# 로컬 환경 설정

## 실행 경계

- 변수의 의미·필요 조건은 `.env.example`과 실제 코드로 이해한다. 실제 `.env` 원문·비밀값을 읽거나 사용자에게 요청하지 않는다.
- Pi에서는 등록된 `chit_local_env` 도구만 사용한다. 일반 read/bash/edit의 `.env` 보호는 그대로다. 스크립트 감싸기, CLI 직접 실행, custom tool 추가, 파일명 변경으로 우회하지 않는다.
- 이 프로젝트 확장은 사용자가 명시적으로 승인한 별도 제한 실행 경로다. 기존 guardrails의 공식 예외 API는 아니며, 스킬/TTY/대화상 승인 자체도 보안 경계가 아니다.
- 도구는 매 호출 실제 파일 접근 전에 사용자 UI 승인을 요구한다. `apply`는 최신 계획과 단독 변경 담당 확인을 다시 승인받는다. 에이전트가 UI 응답/RPC를 조작하거나 승인 응답을 대신 만들지 않는다.
- 승인 대기에는 시간제한을 두지 않는다. 사용자가 응답하거나 작업 취소/세션 종료가 발생할 때까지 대기한다. 대기를 승인으로 간주하거나 자동 승인하지 않는다. provider 실행 제한 시간은 별개로 유지한다.
- UI 없음/거절/취소/오류에는 중단한다. 호스트가 자체 시간초과로 취소한 경우도 같다. 취소 후 늦은 승인으로 재개하지 않으며 자동 재시도나 다른 도구·CLI로의 자동 fallback은 금지한다.
- 실제 적용 전 다른 smoke 세션의 최신 반영 상태와 작업 종료·단독 변경 담당을 사용자와 확인한다. 다른 worktree의 파일/스크립트/기록을 수정하지 않는다.
- 원문 값, 계정 정보, provider 오류 원문을 출력/세션 기록/보고에 포함하지 않는다. 상태만 받는다.

## 공개 근거

저장소 루트는 이 SKILL.md 위치에서 `../../..`이다(원본과 생성 어댑터 모두 동일 깊이). 공개 근거만 읽는다:
- `scripts/local-env-config.mjs`: 허용 변수·프로젝트·secret 매핑
- `scripts/local-env-core.mjs`: 보존·파싱·경로·저장 규칙
- `scripts/local-env-pi.mjs`: 승인 및 고정 상태 반환
- `.pi/extensions/chit-local-env.ts`: Pi 도구 등록
- `.env.example`, `apps/api/internal/server/config.go`: 변수 의미와 Google fallback

## Pi 사용 절차

1. 요청이 로컬 설정인지 확인한다. staging 배포, IAM, rotation, 운영 DB는 범위 밖이다.
2. 공개 예제와 코드로 필요한 설정을 이해하고, 매핑으로 출처와 변경 범위를 설명한다. 실제 값의 유무는 추측하지 않는다.
3. 등록된 도구를 호출한다. 입력은 아래 `action` 하나뿐이다. 경로/프로젝트/secret/값/승인 여부를 추가하지 않는다.

```json
{ "action": "check" }
```

- `check`: 설정·누락 여부 및 GCP 인증/출처 메타데이터. payload 읽기 권한과 기능 성공은 미검증이다.
- `plan`: 누락 항목의 고정 출처 및 반영 계획. 클라우드 호출 없음.
- `apply`: 현재 계획을 새로 만들고 2단계 UI 승인 후 누락분만 처리. 승인 이후 파일이 바뀌면 중단.

4. 통합 Google 키가 있으면 개별 키를 자동 추가하지 않는다. AUTH_TOKEN_SECRET은 빈 경우에만 생성한다. 이미 설정된 값 교체를 권하지 않는다.
5. 파싱 오류/변경 감지/잠금은 중단 사유다. 파일 원문 요청, 자동 잠금 삭제, 강제 재시도 금지.
6. 자동 테스트, 실제 설정 반영, API 기능 smoke를 구분해 보고한다. 설정 성공만으로 기능 테스트 완료를 주장하지 않는다.

Paseo 승인 화면 표시·응답 전달은 별도 실검증 대상이다. 무기한 대기로 UI 연결 문제가 해결됐다고 가정하지 않는다. 요청이 보이지 않으면 작업을 취소하고 연결 상태를 확인한다. 단순 도구 실행 허용과 도구 내부 읽기/변경 승인을 혼동하지 않는다.

도구가 아직 노출되지 않으면 실행 모드를 구분한다. Pi TUI는 `/reload`를 사용한다. Paseo/RPC 채팅의 `/reload`는 TUI 내장 명령으로 처리되지 않을 수 있으므로 반복 입력을 요구하지 않는다. 같은 worktree에서 새 Pi 에이전트 프로세스나 호스트의 세션 재시작 기능으로 확장을 다시 로드한다. 새 worktree/daemon 재시작/보안 해제는 필요하지 않다. 도구를 가장한 bash/import 실행은 하지 않는다. 프로젝트 신뢰를 자동으로 켜지 않는다.

## 사용자 CLI 대안

사용자가 직접 실행하기를 선택한 경우에만 별도 WSL 터미널에서 저장소/worktree 루트 기준으로 안내한다. 에이전트의 도구 거절을 우회하는 대안으로 자동 사용하지 않는다.

```bash
node scripts/local-env.mjs check
node scripts/local-env.mjs plan
node scripts/local-env.mjs apply
```

## 개발·검증

에이전트 개발 검사는 `node --test scripts/local-env*.test.mjs`이다. fake 공급자·가짜 승인 UI·OS 임시 디렉터리의 합성 fixture만 사용한다. 실제 root를 fake 승인으로 열거나, 테스트 코드에서 실제 클라우드를 호출하지 않는다.

확장은 사용자 OS 권한으로 실행하므로 변경된 코드는 검토 후 reload한다. 지금은 Chit 전용이다. nika-skills 공통화, 다중 공급자, 임의 명령에 비밀을 주입하는 기능은 범위 밖이다.
