# 개발 재개를 위한 문서·Harness 리팩토링 — 통합 설계

- Status: Approved scope; PR 1 implements ownership only, PRs 2–6 remain planned.
- Type: Documentation/process change; not an application feature.
- Source: User-approved six-PR breakdown in the current conversation.
- Execution plan: [통합 실행 계획](documentation-onboarding-refactor.plan.md)
- Canonical documentation rule: [documentation.md](../../.harness/rules/core/documentation.md)
- Storage: Existing `docs/features/` convention retained until PR 6 performs a coordinated migration.

## 문제와 목표

기능별 설계와 에이전트 규칙은 존재하지만, 현재 구조·실행·검증 방법을 사람이 한곳에서 이해하기 어렵다. 이 작업은 디렉터리 이름 변경보다 개발 재개 경로 확보를 우선한다.

- 사람은 README만으로 구조를 이해하고 개발 환경 실행, 작은 변경, 검증을 수행한다.
- 에이전트는 AGENTS와 필요한 `.harness` 기준으로 작업하며 README를 일반 구현 컨텍스트로 읽지 않는다.
- 각 정보의 원본은 하나이며, README는 원본을 독자에 맞게 설명한다.
- 현재 기준과 과거 설계 기록을 구분한다.
- 작은 작업의 불필요한 절차를 줄이되 안전 규칙과 실행 가능한 검사는 유지한다.

## 정보 구조

```mermaid
flowchart TD
    A[AGENTS: 에이전트 진입점] --> H[.harness: 작업 기준]
    S[기능 명세: 요구사항] --> W[구현 및 검증]
    H --> W
    C[코드·설정·API·SQL 계약] --> W
    H --> R[README: 사람용 안내]
    C --> R
    W --> R
    P[계획·결정 기록] -. 필요한 경우에만 참조 .-> W
```

README에서 규칙을 역으로 도출하지 않는다. README에만 필수 지식이 있으면 실제 구현과 사용자 의도를 확인해 원본을 먼저 보완한다. 같은 사실을 독자별로 설명하는 중복은 허용하지만 독립적인 기준의 중복은 금지한다.

## 범위

### 포함

- 문서 역할·우선순위·README 영향 검토 규칙.
- Windows/WSL 로컬 API·DB·MinIO·Metro 실행 안내와 필요한 최소 설정.
- iPhone 개발 빌드 및 기기 연결 검증; preview와 개발 빌드 구분.
- 한 파일의 사람용 README: 구조도, 실행 위치, 선행 조건, 성공 기준, 문제 해결.
- 근거에 따른 Harness 통합·축소와 생성 어댑터 갱신.
- spec/plan 작성 정책과 기존 문서의 상태·대체 관계·참조 정리.

### 제외

- 앱 기능·도메인 재설계, 코드 디렉터리 대규모 이동, 기술 식별자 일괄 변경.
- miniPC Kubernetes, 운영 네트워크·공개 도메인·HA·데이터 이전: `ai-homelab` 범위.
- 외부 위키 도입, 모든 과거 문서 재작성, 모든 PR의 spec/plan 강제.
- 유료 클라우드 시뮬레이터 및 Android 실행 환경의 필수 도입.
- 승인 없는 빌드 과금, 배포, 자격 증명 변경, 공개 터널 생성.

## 환경 기준과 미확정 사항

| 항목 | 결정 / 미확정 |
|---|---|
| 코드·테스트 실행 | Windows의 WSL2를 기본으로 한다 |
| 컨테이너 | Docker Desktop WSL 연동 또는 WSL Docker 중 현재 설치 상태를 확인해 하나 선택 |
| 초기 모바일 확인 | 실제 iPhone; Windows의 로컬 iOS Simulator를 전제하지 않음 |
| 네트워크 | WSL 모드·방화벽·LAN 접근을 실제 PC에서 확인; API·Metro·파일 URL 각각 검증 |
| iOS 개발 빌드 | Apple Developer/서명/기기 등록 권한 확인 필요 |
| 운영 | miniPC는 개발 테스트 대상이 아님; 기존 Cloud Run 경로의 폐기는 별도 결정 |
| Android·클라우드 자동화 | 후속 선택 작업; 비용·접근·호환성 확인 전 필수 의존성으로 삼지 않음 |

이 저장소를 Linux 에이전트 환경에서 검사한 결과를 Windows/iPhone 실행 성공으로 표현하지 않는다.

## 인수 조건

1. 문서 원본과 독자, README 읽기 예외가 명확하다.
2. 생성 어댑터는 원본에서 동기화하며 직접 수정하지 않는다.
3. README의 기본 개발 경로가 운영 자격 증명·서버 없이 동작한다.
4. 최초 준비와 반복 실행·종료·검증이 구분되어 있다.
5. iPhone에서 개발 API 요청과 화면 변경 반영을 확인한다. 미수행은 명시적으로 blocked/not run 처리한다.
6. 사람은 `.harness` 해석 없이 작은 화면 변경과 검증을 수행한다.
7. 작은 수정/API·DB 변경/위험 작업에 대해 필요한 절차와 승인이 유지된다.
8. 현재 명세와 과거 계획의 역할이 구분되고 이동한 문서의 참조가 유효하다.
9. 절차 변경 PR마다 README 영향 검토와 실행 증거를 남긴다.

## PR 1 조사: 근거와 처리 후보

아래는 선택한 진입점·규칙·설정에 대한 정적 조사다. 모든 provider의 런타임 사용 여부나 모든 기능의 완료를 검증한 것은 아니다.

| 대상 | 확인한 근거 | 처리 / 담당 PR |
|---|---|---|
| `AGENTS.md`, core rules | 에이전트 기준은 있으나 사람/에이전트 독자 경계가 불명확 | 역할·개발 경계 추가 / 1 |
| docs-cleanup rule, README | README source-of-truth 표현 및 `.pi/rules` 원본 안내가 `.harness` 기준과 충돌 | 원본 방향 바로잡기 / 1 |
| README Verify vs `package.json` | 실제 verify에는 배포 스크립트 테스트·lint·format·모바일 테스트도 포함 | 검증 목록 동기화 / 2, 전체 편집 / 4 |
| `.tool-versions`, lockfile, CI | Node pin 부재; README 20+와 의존성 최소 버전 차이, CI는 20.19.3 | 호환 버전 확정 후 관련 설정 동시 수정 / 2 |
| `compose.yaml`, `.env.example` | 기존 DB·MinIO 진입점 존재; Windows 실행 미검증 | 재사용 우선, 주소·종료·데이터 보존 검증 / 2 |
| `apps/mobile/eas.json` | preview만 있으며 별도 development profile 없음 | 개발 빌드 경로 추가 검토 / 3 |
| `scripts/mobile-e2e-ios.mjs` | 로컬 simctl 기반, 기본 app ID가 Expo Go | 지원 환경·검증 범위 표시; Ubuntu/WSL에서 가능하다고 주장하지 않음 / 3 |
| `.harness/policies/default.yml`, contracts, skills | lightweight에도 여러 산출물, spec/plan 경로가 여러 계층에 연결됨 | 역할·소비자 추적 후 통합 후보 판단 / 5 |
| provider 문서 | default policy가 ouroboros/superpowers provider를 참조 | 현재 참조되므로 미사용으로 단정하거나 삭제하지 않음; 역할·실행 증거 확인 / 5 |
| `.pi/.claude/.agents` | sync-adapters가 생성하고 validator가 대조 | 수동 중복이 아닌 설치 표면으로 유지 / 모든 관련 PR |
| `docs/features/0450*`, `0451*` | Ready·Future 표현과 후속 구현/Implemented 문서가 공존 | 인수 조건 확인 후 상태·현재성 정리; 자동 완료 처리 금지 / 6 |
| `docs/features` 참조 | AGENTS, mobile rules, skills, contracts에 기존 위치 연결 | 위치만 먼저 바꾸지 않고 소비자와 함께 전환 / 6 |
| `.harness/history`, `.harness/evals` | recorder와 정책 평가 소비자 존재 | 무조건 삭제하지 않고 실제 활용·유지 비용 검토 / 5 |
| `scripts/deploy.mjs`, staging skill | Cloud Run·알림 워커 경로가 실제로 존재 | 보존; README는 기존 경로와 미래 운영 결정을 구분 / 4 |

## 삭제 및 이동 원칙

PR 1은 어떤 workflow/provider/기능 문서도 삭제하지 않는다. PR 5는 소비자·보호하던 오류·대체 검사·rollback 범위를 확인한 뒤 중복/미사용 항목만 제거한다. PR 6은 기존 혼합 명세를 기계적으로 두 문서로 분해하지 않는다. 현재 rule/tier/run 계약은 해당 후속 PR에서 변경하기 전까지 유효하다.
