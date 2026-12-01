# 문서·Harness 리팩토링 — 통합 실행 계획

- Status: PR 1 merged; PR 2 implemented and verified, awaiting merge; PRs 3–6 planned.
- Scope and acceptance: [통합 설계](documentation-onboarding-refactor.spec.md)
- This is a change record, not a second operating manual.

## 순서와 공통 경계

```text
PR 1 기준 확정
  -> PR 2 WSL 백엔드
  -> PR 3 iPhone 개발 경로
  -> PR 4 README 통합 [개발 재개 가능]
  -> PR 5 Harness 축소
  -> PR 6 설계 기록 전환 및 검증
```

각 PR은 변경한 절차를 그 PR에서 README에 반영한다. PR 4까지 오래된 안내를 방치하지 않는다. 실제 사용자 PC/기기와 계정이 필요한 검증은 Linux 정적 검사로 대체하지 않는다. 운영 환경에 연결하거나 `ai-homelab`을 변경하지 않는다.

## PR 1 — 문서 역할·기준 확정

- 변경: AGENTS, 문서 소유권 규칙, context/cleanup/completion 규칙, 필요한 생성 어댑터.
- 산출물: 이 계획과 통합 설계, 근거 있는 정리 후보 목록.
- README: 독자·Windows/WSL 목표·미검증 상태 표시 및 원본 경로 수정. 제품명은 Chit, 일반 규칙·skill 제목에서는 불필요한 이름 제거.
- 추가 승인 범위: 완료된 migration 체크리스트 제거. 참조/현재 대체 원본/Git 보존 근거는 통합 설계에 기록. 고유 지식이 있는 문서는 이전 계획 없이 삭제하지 않음.
- 제외: 대규모 문서 이동, provider 삭제, 실행 환경/앱 설정 변경.
- 검증: docs-cleanup blocking checks, worktree isolation, diff whitespace, 신규 링크와 규칙 참조 확인.
- 인수: 원본과 독자 경계가 일관되고 후속 PR 범위를 미리 구현하지 않음.

## PR 2 — Windows/WSL 로컬 개발 기반

- 대상: tool versions, package scripts, `.env.example`, compose, 필요한 최소 scripts, agent rule, README.
- 현재 Docker 설치 방식 확인 후 기본 경로 하나 선택; 기존 명령 재사용 우선.
- Node 의존성 최소 버전과 CI 버전을 함께 검토한다.
- 개발용 DB·MinIO·마이그레이션·API 시작/종료/재실행을 정리한다.
- 데이터 삭제는 일반 종료와 분리하고 운영 주소·자격 증명을 기본값으로 두지 않는다.
- 검증: 변경 스크립트 테스트, WSL에서 health/ready, 마이그레이션, 재시작 후 데이터 보존.
- 인수: 운영 접근 없이 로컬 백엔드 실행 가능.

### PR 2 실행 기록

- 실제 환경: Windows 10 + Ubuntu 26.04.1 WSL2(WSL 3.0.5), NAT. 초기 Docker/볼륨 없음, Windows·WSL의 개발 포트 비어 있음. 승인 후 공식 WSL Docker Engine 29.10.1 / Compose 5.8.1 설치, Desktop 중복 설치 없음.
- 도구: Node 22.23.3의 lockfile engine 조건 622개 충족, pnpm 9.15.9 frozen install, Go 1.22.5에서 전체 `pnpm verify` 통과(모바일 테스트 881개 포함). Harness sync/validate·기존 Harness 테스트 15개, worktree/UI/bugfix 해당 여부 검사 통과.
- 실제 WSL smoke: MinIO 공식 릴리스 소스 빌드, DB healthy·MinIO ready·비공개 버킷 init 종료 0, migration 36개 적용 및 재실행, API 최초/재실행 health·ready HTTP 200. 일반 down/up 후 DB 행·객체 내용 보존, 익명 객체 GET 403 확인.
- 초기화 실패 경로: 정상/연결 재시도 성공/30회 연결 실패/버킷 생성 실패/정책 실패의 셸 검증 통과. 별도 wrapper는 추가하지 않았다.
- 리소스 관찰: 동작 중 DB 약 22MiB·MinIO 약 64MiB, WSL 사용 약 1.9GiB. 개인 PC의 메모리 상한은 승인에 따라 12GB로 저장했지만 활성 세션 보호를 위해 WSL 재시작은 미수행; 이번 smoke는 기존 약 10GB 상한에서 실행했다.
- 종료 상태: API와 로컬 컨테이너 종료, 이 run이 만든 확인용 schema/객체만 제거, migration이 적용된 named volume 두 개 보존. root develop과 이전 worktree/run, 기존 환경 파일은 보존했다.
- 미수행: WSL 전체 재시작 후 12GB 적용 확인, iPhone·Metro·실제 OAuth/파일 기능, staging/운영 배포. 기기 smoke는 PR3 범위다.

## PR 3 — iPhone 개발 빌드와 연결

- 대상: EAS profiles, mobile dependencies/config, 환경 샘플, 규칙, README.
- Apple 계정·서명·등록 상태를 확인하고 빌드 실행/비용을 승인받는다.
- development와 preview 역할을 분리하며 SDK 호환 의존성을 확인한다.
- WSL 네트워크·방화벽을 확인하고 iPhone에서 Metro/API/파일 URL을 각각 검증한다.
- 기존 iOS E2E 명령의 Mac/Expo Go 전제를 명시한다.
- 검증: 설치, API 응답, Fast Refresh, 테스트 파일 업로드/열람; typecheck 및 관련 테스트.
- 인수: 사용자 iPhone에서 로컬 수정 확인. 권한·기기 부재 시 blocked로 기록.
- 제외: Android 구축, 유료 시뮬레이터 도입, 실제 OAuth 전체 검증.

## PR 4 — 사람용 README 통합

- 대상: README 및 발견된 원본 기준 누락.
- 목차: 제품/도메인 -> 구조도 -> 최초 준비 -> 평소 실행/종료 -> 코드 탐색 -> 검증 -> 빌드/기존 배포 구분 -> 문제 해결 -> 설계 기록 탐색.
- WSL/Windows/iPhone의 명령 실행 위치, 선행 조건, 성공 기준을 표시한다.
- 운영 인프라를 새로 설계하지 않고 기존 Cloud Run 안내와 향후 별도 결정을 구분한다.
- 검증: 사용자가 README만 따라 작은 변경과 검증까지 진행하는 walkthrough.
- 인수: `.harness` 해석과 과거 대화 없이 개발 재개 가능.

## PR 5 — Harness 축소

- 대상: 조사로 확인된 중복 규칙, workflow/policy/contract/provider 연결, validators, generated adapters.
- 소비자와 실제 보호 목적을 확인하고 삭제/통합 근거를 PR에 남긴다.
- 작은 변경의 산출물을 줄이되 API·DB·생성 코드·보안·승인 경계는 유지한다.
- 검증: 문구 수정/API·DB 변경/위험 작업/절차 변경 시나리오별 규칙 선택과 검사, adapter sync, harness tests.
- 인수: 불필요한 절차 감소를 전후 비교로 설명하고 안전한 경로는 유지.

## PR 6 — 설계 기록 전환과 유지 검사

- 대상: `docs/features` 분류 결과, proposed `docs/specs`/`docs/plans`, skills/templates/rules/scripts 참조.
- 기능 또는 일관된 변경 단위로 저장하고 PR마다 문서를 강제하지 않는다.
- current/proposed/historical/superseded 역할과 대체 문서 연결을 명시한다.
- 기존 혼합 문서는 일괄 분할하지 않으며 대량 이동이면 6A 정책/현재 문서, 6B 나머지 이동으로 분리한다.
- 검증: 링크·오래된 경로·주요 명령 일치, 어댑터 동기화, README 탐색.
- 인수: current 기준을 과거 계획과 혼동하지 않고 참조가 유효함. 전환 중 이중 위치에는 종료 조건을 둠.

## 이름 전환 후속 PR

원래 6개 작업에 다음을 독립적인 PR로 추가한다. PR 1에서는 기술 식별자나 실행 명령을 바꾸지 않는다.

### PR N1 — 저장소 내부 식별자와 잔여 문구 정리

- PR 1 이후 별도로 진행하며, PR 2–6에서 변경하는 명령/어댑터 경로와 충돌하지 않도록 순차 merge한다. README 최종 편집 전에 진행하는 것이 바람직하다.
- root/workspace packages, Go module/imports, OpenAPI 생성 입력/출력, scripts/tests/CI, skill discovery IDs와 sync/validate 소비자를 함께 변경한다.
- 제품명은 Chit, namespace는 chit, 스킬 ID는 chit-*을 기준으로 하되 실제 모듈 저장소 URL을 먼저 확인한다.
- 일반 문서·과거 설계의 잔여 제품명과 명령도 점검한다. 외부 리소스 URL과 앱 ID를 허위 값으로 치환하지 않는다.
- 로컬 DB/버킷 변경은 기존 볼륨을 자동 삭제하지 않고 명시적인 이전 또는 신규 환경 선택을 제공한다.
- 검증: frozen install, generate, full verify, harness sync/validate 및 discovery, 잔여 이름 분류, 로컬 데이터 보존.

### PR N2 — 외부 앱·서비스 식별자 이전 설계 및 승인된 변경

- N1과 독립적으로 외부 자원 목록/소유권/실제 배포 상태를 조사한다.
- bundle ID, Android application ID, scheme/deep links, Apple/Kakao, EAS, cloud resource와 Terraform state의 매핑·이전·rollback을 설계한다.
- `ai-homelab` 운영 책임과의 접점은 별도 합의한다. 조사/설계가 인프라 변경 승인을 뜻하지 않는다.
- 기존 사용자 앱·서명·로그인·초대 링크·데이터 보존을 확인한 뒤 명시적 승인 아래 변경한다. 큰 범위면 설계와 각 자원 이전을 별도 PR로 분할한다.
- 인수: 실제 등록 값과 문서가 일치하며, 확인된 호환성과 잔여 blocker를 기록한다. 외부 권한이 없으면 미완료로 남긴다.

## 후속 / 별도 승인

- Android 에뮬레이터 경로.
- Expo Simulators 등 클라우드 UI 자동화: 비용, 접근, 프로젝트 호환성 확인 후 선택.
- `ai-homelab` 운영 연동·실제 배포·데이터 이전은 별도 작업.

## 리뷰와 증거

- 이 두 문서에 공통 배경을 유지하고 PR 본문에는 해당 범위·검증·남은 제약만 기록한다.
- 실행 명령을 새로 정의할 때는 코드/설정과 agent 기준을 먼저 확인한다.
- 각 PR은 자동 검사와 수동 WSL/iPhone smoke, 외부 빌드/배포 결과를 구분한다.
- 후속 단계는 실제 증거 없이 완료로 갱신하지 않는다.
- 파일 이동과 의미 변경은 가능한 한 분리하고, 각 PR은 독립적으로 되돌릴 수 있게 한다.
