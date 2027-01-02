# Chit

칫(Chit)은 친구들과 여행할 때 다음 목적지로 바로 길을 찾고, 함께 쓴 돈을 사람별로 정산하는 앱입니다. [Chit이 풀려는 문제](docs/product/identity.md)와 [실행 계획](docs/product/roadmap.md)에서 제품의 방향을 확인할 수 있습니다.

## 이 문서의 역할과 정리 상태

이 README는 사람이 프로젝트를 이해하고 직접 실행하기 위한 안내입니다. 명령·설정과 에이전트 작업 기준을 확인한 뒤 설명에 반영하며, 에이전트 규칙의 원본으로 사용하지 않습니다.

개발·테스트 환경은 **Windows + WSL2**, 초기 앱 확인 기기는 **iPhone**을 기준으로 정리하고 있습니다. 미니PC는 운영 전용입니다. Chit에서 앱 코드와 DB 마이그레이션을 관리하고, 서버 설치·권한·백업·클러스터 운영은 `homelab-infra` 담당자에게 요청합니다. 운영 릴리스는 `homelab-apps`에서 별도로 검토합니다. 로컬 테스트에 운영 API·DB·자격 증명을 사용하지 않습니다.

**로컬 백엔드는 실제 Windows/WSL2에서 DB·MinIO·migration·API health/ready와 종료 후 데이터 보존을 확인했습니다.** iPhone 개발 빌드·Metro·기기 네트워크는 아직 검증하지 않았으며 후속 PR3에서 다룹니다. 전체 README 통합은 PR4 예정이고, 로컬 iOS Simulator 실행에는 Mac이 필요합니다. GitHub Actions에서 로그인과 여행 생성을 확인하는 방법은 [iOS Simulator](#ios-simulator)를 참고하세요.

## Monorepo Overview

이 저장소는 `pnpm` workspace 기반 monorepo입니다.

```text
apps/mobile             Expo + React Native app
apps/api                Go API server
packages/api-contract   OpenAPI contract and generated TypeScript client
```

## Stack and Source of Truth

| Area | Technology / Source |
|---|---|
| Mobile | Expo, React Native, Expo Router |
| API | Go, chi, `net/http` |
| API Contract | `packages/api-contract/openapi.yaml` |
| API generated code | `apps/api/internal/openapi/`, `packages/api-contract/gen/ts/` |
| DB | PostgreSQL, goose migrations, sqlc + pgx |
| DB schema/query source | `apps/api/migrations/`, `apps/api/schema.sql`, `apps/api/queries/` |
| Mobile brand/design | `docs/features/0341-chit-brand-design-system.md` |
| Mobile design tokens | `apps/mobile/lib/design/theme.ts` |
| Shared mobile primitives | `apps/mobile/lib/design/components.tsx` |
| Agent workflow rules | `.harness/` (`.pi/rules/`는 생성된 호환 어댑터) |


## Prerequisites

로컬 명령은 **WSL2 Ubuntu의 Bash**에서 실행합니다. 저장소도 `/home/<user>/...`에 두세요. Windows PowerShell은 WSL 확인에만 사용하고, 아래 `pnpm`·Go·Docker 명령은 WSL에서 실행합니다.

| 준비 | 기준 / 확인 | 용도 |
|---|---|---|
| Node.js | `.tool-versions`의 22.23.3 / `node --version` | 잠긴 React Native·Metro 의존성의 Node 요구 충족 |
| pnpm | `package.json`의 9.15.9 / `pnpm --version` | workspace 의존성과 공통 명령 |
| Go | `.tool-versions`의 1.22.5 / `go version` | API·migration·codegen, CI와 동일 |
| Docker Engine + Compose 플러그인 | `docker version`, `docker compose version` | 로컬 PostgreSQL·MinIO |

이미 사용하는 asdf 또는 mise로 `.tool-versions`의 도구를 준비합니다. 예를 들어 asdf 사용자는 필요한 플러그인이 설치된 상태에서 `asdf install`, mise 사용자는 `mise install` 후 셸 활성화를 확인합니다. 버전 관리자를 추가로 설치할 필요는 없습니다. CI의 Node 버전도 `.tool-versions`에서 읽습니다.

Node에 포함된 Corepack으로 pnpm을 활성화할 수 있습니다. `pnpm` 명령이 없으면 `corepack pnpm`으로도 실행할 수 있습니다.

```bash
# WSL, 저장소 루트(또는 작업 중인 worktree 루트)
corepack enable
pnpm --version
pnpm install --frozen-lockfile
```

성공 기준은 버전 확인과 frozen install 종료 코드 0입니다. Terraform·Google Cloud SDK·EAS CLI·Apple 서명은 로컬 백엔드 실행의 선행 조건이 아닙니다. 기존 staging/internal 배포 때만 별도로 준비합니다.

로컬 기본 경로는 **WSL Ubuntu의 Docker Engine + Compose 플러그인**입니다. 미설치 상태라면 [Docker 공식 Ubuntu 설치 안내](https://docs.docker.com/engine/install/ubuntu/)로 해당 Ubuntu 버전에 맞는 Engine과 Compose 플러그인을 설치합니다. systemd를 사용하는 WSL에서 서비스를 시작하고, 현재 사용자를 `docker` 그룹에 추가한 뒤 새 WSL 터미널을 열어 권한을 적용합니다.

```bash
# WSL, Engine 설치 후 최초 1회
sudo systemctl enable --now docker
sudo usermod -aG docker "$USER"
# 새 WSL 터미널에서 docker version으로 Client와 Server가 모두 보이는지 확인
```

Docker는 기존 설치를 먼저 확인하고 **한 가지 엔진만** 사용합니다. Docker Desktop을 사용한다면 WSL2 백엔드와 해당 Ubuntu의 WSL integration을 켜고, WSL에 별도 Engine을 중복 설치하지 않습니다. WSL Engine을 사용한다면 해당 Ubuntu의 서비스를 사용합니다. 설치·리소스·방화벽 설정은 저장소 명령이 자동 변경하지 않습니다.

```bash
# Windows PowerShell: Ubuntu가 VERSION 2인지 확인
wsl --list --verbose

# WSL: 실제 연결 대상과 기존 데이터 확인
# 의도한 로컬 엔진인지 확인한 뒤 진행합니다.
docker context show
docker version
docker compose version
docker compose ls
docker volume ls
ss -lnt
```

5432(DB), 8080(API), 9000(MinIO), 9001(MinIO console)이 이미 사용 중이면 소유자를 확인하세요. 다른 프로젝트·컨테이너를 임의로 종료하지 않습니다. Docker 연결 오류는 Desktop 실행/Ubuntu 통합 또는 선택한 WSL Engine의 서비스·권한부터 확인합니다.

## Mobile UI

모바일 브랜드/디자인 기준은 `docs/features/0341-chit-brand-design-system.md`, 구현 규칙은 `.harness/rules/code/mobile-ui.md`, 토큰은 `apps/mobile/lib/design/theme.ts`, 공용 primitive는 `apps/mobile/lib/design/components.tsx`를 기준으로 합니다. 브랜드 에셋은 `apps/mobile/assets/brand/`에 있습니다.

## Route compatibility

`/events/*`는 outing/event-first 화면의 신규 표면입니다. `/trips/*`는 Day, 숙소, 항공편, 지도, 여행 전용 장부 anchor가 남아 있는 trip-specific planning 호환 route로 유지합니다. `/trips/*` 종료는 event route parity와 저장된 deep link migration이 준비된 뒤 별도 slice에서 결정합니다.

## OpenAPI/codegen Workflow

API 계약 변경은 항상 `packages/api-contract/openapi.yaml`에서 시작합니다.
Generated 파일을 직접 수정하지 않습니다.

1. `packages/api-contract/openapi.yaml`을 수정합니다.
2. repository root에서 `pnpm generate`를 실행합니다.
3. OpenAPI 변경과 generated diff를 함께 review합니다.
4. custom server/mobile behavior는 non-generated 파일에 구현합니다.
5. `pnpm verify`로 generated drift와 downstream integration을 확인합니다.

### Generate OpenAPI and DB Artifacts

```bash
pnpm generate
```

`pnpm generate`는 OpenAPI artifact와 sqlc DB artifact를 재생성하는 단일 entrypoint입니다.
별도의 global `oapi-codegen`, `openapi-typescript-codegen`, `sqlc` 설치가 필요하지 않습니다.

Pinned generator tooling:

- OpenAPI Go: `oapi-codegen@v2.4.1` via `go run github.com/oapi-codegen/oapi-codegen/v2/cmd/oapi-codegen@v2.4.1`
- OpenAPI TypeScript: `openapi-typescript-codegen@0.29.0` via workspace devDependency and `pnpm-lock.yaml`
- SQLC Go: `sqlc@v1.27.0` via `CGO_ENABLED=0 go run github.com/sqlc-dev/sqlc/cmd/sqlc@v1.27.0`

Committed generated artifacts:

- `apps/api/internal/openapi/server.gen.go`
- `apps/api/internal/db/`
- `packages/api-contract/gen/ts/`

These generated artifacts are read-only, committed, and reviewable. Update them only by running `pnpm generate`.

## Local Environment

이 절차는 로컬 백엔드용입니다. 아래 모든 명령의 실행 위치는 **WSL의 저장소/worktree 루트**이며 `.env.stage`나 운영 주소·자격 증명을 사용하지 않습니다.

처음 한 번만 루트에 `.env`를 준비합니다. 기존 파일이 있으면 덮어쓰지 말고 `.env.example`과 필요한 키만 비교하세요.

```bash
# 저장소 루트에서 실행합니다. 기존 파일/링크는 덮어쓰지 않습니다.
umask 077
if [ ! -e .env ] && [ ! -L .env ]; then cp .env.example .env; fi
chmod 600 .env
# 로컬 서명 키 생성: 출력값을 .env의 AUTH_TOKEN_SECRET= 뒤에 저장합니다.
node -p "require('node:crypto').randomBytes(32).toString('hex')"
```

DB·MinIO·API health/ready에는 Google·Apple·OpenAI 등의 실제 키가 필요하지 않습니다. 샘플의 외부 연동 키는 비워 두며, 해당 기능을 테스트할 때만 별도로 채웁니다. `AUTH_ALLOW_DEV_OAUTH=true`는 로컬 개발 로그인용입니다. `.env`와 생성한 서명 키를 Git·이슈·채팅에 올리지 않습니다.

Paseo에서는 Chit 원본에서 작업별로 격리된 백그라운드 워크스페이스를 만듭니다. [생성과 병합 후 보관 절차](.harness/rules/core/worktree.md)를 따르세요. Paseo가 관리하는 외부 경로에는 아래 환경 링크가 자동 생성되지 않습니다. 로컬 환경이 필요한 작업은 저장소 helper를 이용하세요.

저장소 내부의 `.worktrees/`는 루트 `.env`를 공유합니다. 저장소 helper `.pi/bin/worktree-create`가 기존 루트 `.env`를 자동 연결하며, 루트에서 `.env`를 나중에 만들었다면 다음으로 보정합니다.

```bash
# 저장소 루트에서 실행; 기존 파일/링크는 덮어쓰지 않습니다.
.pi/bin/worktree-post-create .worktrees/<worktree-name>
```

기존 `pnpm dev:api`와 migration은 `.env`를 자동으로 읽지 않습니다. 아래 수동 경로에서는 **각 WSL 터미널에서** 실행 전에 로드합니다. Bash로 읽는 파일이므로 공백이 포함된 값은 따옴표로 감싸세요. API만 실행할 때는 [설정을 함께 로드하는 `local:dev`](#설정을-함께-로드하는-localdev)를 사용할 수 있으며, 이 경로에는 `source`가 필요 없습니다.

```bash
set -a
source .env
set +a
```

### 선택 연동 키 안전하게 채우기

Chit 전용 환경 설정 도구는 누락된 Places·Routes·OpenAI 키와 로컬 서명키만 다룹니다. **Pi에서는 사용자 승인 UI가 연결된 `chit_local_env`를 사용**하고, 별도 WSL 터미널에서는 `scripts/local-env.mjs`를 직접 실행할 수 있습니다. 일반 `.env` 접근 보호는 유지합니다. 실제 적용 전 다른 smoke 세션과 최신 반영 상태·단독 변경 담당을 확인하세요.

#### Pi 에이전트에서 사용

검토된 `.pi/extensions/chit-local-env.ts`를 프로젝트 확장으로 로드합니다. **Pi TUI**의 기존 세션은 작업이 끝난 뒤 `/reload`합니다. **Paseo/RPC 채팅에서는 TUI 내장 `/reload`가 일반 프롬프트로 전달될 수 있으므로**, 같은 worktree에서 새 Pi 에이전트 프로세스를 시작하거나 호스트가 제공하는 세션 재시작 기능을 사용합니다. 새 worktree나 daemon 재시작은 필요하지 않습니다. 로드 후 `로컬 환경 설정을 확인해줘` 또는 `/skill:chit-local-env`로 요청하세요. 도구가 보이지 않는다고 에이전트가 CLI로 대신 접근해서는 안 됩니다.

- 에이전트는 공개 `.env.example`과 코드로 변수 의미를 이해하고, `chit_local_env`에 `action: check | plan | apply`만 지정합니다.
- 모든 호출은 파일을 읽기 전에 **대상과 읽기 범위에 대한 UI 승인**을 받습니다. `check` 승인은 GCP 인증/출처 메타데이터 조회도 포함하며 payload는 조회하지 않습니다.
- `apply`는 읽기 승인 후 최신 계획을 만들고 **반영할 키·출처·대상과 단독 변경 담당 여부를 추가로 승인**받습니다. 에이전트가 승인 여부를 인자로 전달할 수 없습니다.
- **승인 대기에는 시간제한이 없습니다.** 다른 세션을 보고 돌아와도 도구가 60초 후 자동 취소하지 않습니다. 승인·거절 응답 또는 작업 취소·세션 종료까지 대기하며, 응답이 없다고 자동 승인하지 않습니다. 승인 전에는 해당 단계의 파일 접근·외부 조회·반영을 시작하지 않습니다. GCP 명령 자체의 실행 제한 시간은 유지됩니다.
- 신뢰되지 않은 프로젝트, UI 없는 실행 모드, 거절·취소·UI 오류는 차단됩니다. 호스트 자체 취소도 승인으로 취급하지 않습니다. 취소 후 늦은 응답은 실행을 재개하지 않으며 승인은 다음 호출이나 재시작에 재사용되지 않습니다.
- Paseo의 승인 질문 표시·응답 연결은 별도 실검증 대상입니다. 요청이 보이지 않으면 작업을 취소하고 연결을 확인하세요. 일반 도구 실행의 ‘허용’만으로 내부 읽기/변경 승인이 완료됐다고 판단하지 않습니다. `apply`의 변경 승인 대기 중에는 같은 프로세스의 대상 파일 작업 대기열이 점유될 수 있으므로 진행하지 않을 요청은 취소하세요.
- 실제 값은 내부에서만 처리하며 에이전트/결과/details에는 고정 키의 상태·계획·반영 결과만 반환합니다. 조회 중 취소되면 반영하지 않습니다. 이미 완료된 원자적 교체는 취소로 되돌리지 않습니다.
- 이 확장은 사용자가 신뢰하는 **별도의 제한 실행 경로**입니다. 기존 guardrails의 공식 예외 기능이 아니며, 설치 소스·전역 설정·일반 도구 보호를 변경하지 않습니다. 확장은 사용자 OS 권한으로 실행되므로 코드 변경을 검토한 뒤 reload하세요. 스킬은 권한을 부여하지 않습니다.

#### 사용자 터미널에서 직접 사용

준비 조건:
- 기존 개발용 Node 22와 Git, WSL의 Linux 파일시스템 사용. Windows 네이티브 실행은 지원하지 않습니다.
- root `.env`가 이미 있어야 합니다. 위의 최초 준비 절차를 사용하며, root 파일은 현재 사용자 소유의 일반 파일이어야 합니다. root 디렉터리는 다른 사용자에게 쓰기 가능하면 안 됩니다.
- worktree에서는 예상한 root 파일로 향하는 symlink가 있어야 합니다. 도구는 링크를 그대로 유지합니다.
- GCP 확인/조회에는 기존 로그인된 `gcloud`를 사용합니다. `~/.local/google-cloud-sdk/bin/gcloud`가 있으면 사용하고, 없으면 PATH에서 찾습니다. 추가 로그인이나 설치를 자동 수행하지 않습니다.

저장소 또는 해당 도구가 있는 worktree의 루트에서 실행합니다:

```bash
node scripts/local-env.mjs check
node scripts/local-env.mjs plan
node scripts/local-env.mjs apply
```

| 명령 | 결과 및 부작용 |
| --- | --- |
| `check` | 값 대신 설정 상태, GCP 인증·출처 메타데이터 조회 가능 여부 표시. secret payload는 읽지 않음 |
| `plan` | 키별 유지/가져오기/로컬 생성 계획. 클라우드 호출 및 파일 변경 없음 |
| `apply` | 현재 계획을 다시 표시한 뒤 `APPLY` 입력을 받아 반영. 모든 조회 성공 이후에만 대상 파일 교체 |

공개 매핑의 원본은 `scripts/local-env-config.mjs`입니다. GCP 프로젝트는 `i-um-488511`이고 각각 `i-um-staging-google-places-api-key`, `i-um-staging-google-routes-api-key`, `i-um-staging-openai-api-key`의 `latest`를 사용합니다. 기존 값은 그대로 두며, 통합 `GOOGLE_MAPS_API_KEY`가 있으면 이를 사용하는 개별 Google 키도 추가하지 않습니다. `AUTH_TOKEN_SECRET`은 비어 있을 때만 로컬 생성합니다. staging 서명키·DB URL·GCS private key는 가져오지 않습니다.

신규 값은 화면에 출력하지 않고, 제한된 임시 파일을 거쳐 권한 `0600`으로 원자적으로 교체합니다. 조회 실패 시 대상 파일은 바뀌지 않습니다. 재실행은 이미 채워진 값을 유지합니다. `--yes`, 임의 출력 경로·프로젝트·secret 옵션, 서버 자동 실행은 없습니다.

**제한 및 실패 대응:**
- `KEY=value`, 단일행 작은따옴표/큰따옴표 값, 주석과 `export KEY=value`만 지원합니다. 중복 키, 다중행 값, 명령 치환, 모호한 escape는 추측해서 수정하지 않고 중단합니다. 신규 값의 작은따옴표·개행·제어문자도 거부합니다. 복잡한 파일은 사용자가 로컬에서 확인하고, 원문을 채팅에 붙이지 마세요.
- 계획 이후 파일·링크 변경을 감지하면 중단합니다. 잠금은 이 도구끼리만 조율하므로 다른 편집기나 일회성 스크립트와 동시에 실행하지 마세요. 외부 writer와의 완전한 원자적 비교·교체를 보장하지 않습니다.
- 강제 종료/OS 오류 시 root에 `.env.chit-local-env.lock` 또는 `.chit-local-env-*.tmp`가 남을 수 있습니다. 담당 프로세스가 종료되었는지 사용자가 확인한 뒤 로컬에서 정리하세요. 임시 파일에는 값이 있을 수 있어 열거나 공유하지 마세요. 자동 잠금 삭제는 하지 않습니다.
- `check` 성공은 payload 읽기 권한·키 유효성·Google/OpenAI 기능 성공을 의미하지 않습니다. 오류 원문은 의도적으로 숨깁니다. 파일 교체 후 디렉터리 동기화 실패는 별도 경고로 표시합니다.
- 자동 검증은 `node --test scripts/local-env*.test.mjs`의 가짜 공급자/승인 UI/임시 파일 기반입니다. 실제 root 적용·GCP payload 권한·Pi/Paseo 승인 UI·사용자 터미널 흐름·기능 smoke는 별도 수동 검증 대상입니다.

에이전트 지침은 `.harness/skills/local-env/SKILL.md`에서 관리합니다. Pi에서는 어댑터 반영 및 reload 후 `/skill:chit-local-env`로 안내받을 수 있습니다. 스킬은 접근 권한을 부여하지 않습니다. 이 도구는 우선 Chit 전용이며, 검증된 공통 처리와 프로젝트 매핑의 향후 분리는 [설계 기록](docs/features/secure-local-env.md)에 정리합니다.

### 설정을 함께 로드하는 local:dev

공유 root `.env`가 준비되어 있고 **로컬 DB·MinIO 및 migration이 이미 완료된 상태**에서, 구현 checkout의 WSL 루트에서 실행합니다. 기존 서버/다른 worktree와 실행 담당을 먼저 확인하세요. 이 명령은 인프라·migration을 자동 실행하지 않습니다.

```bash
pnpm local:dev start
pnpm local:dev status
pnpm local:dev stop
```

- `start`: 제한된 데이터 파서로 공유 설정을 읽고 필수 키/로컬 주소/포트를 검사합니다. 고정 Go build 후 필요한 설정만 API 자식 프로세스에 전달하며, `/health`와 `/ready`가 성공하면 `running`을 반환합니다. API는 백그라운드에서 유지됩니다.
- `status`: 실행 상태, 소유 checkout 여부, health/readiness boolean만 반환합니다. `.env`를 읽지 않습니다.
- `stop`: **이 checkout이 시작한 API만** 종료합니다. `.env`를 읽지 않고 다른 worktree나 임의 PID를 종료하지 않습니다.
- 설정 파일과 현재 셸 환경은 변경하지 않습니다. 누락 시 `missing_settings`와 키 이름만 반환하며 자동 생성/secret 조회는 하지 않습니다. 이미 실행 중이면 start는 유지(no-op)하고, 설정 변경 반영은 `stop` 후 `start`로 합니다.
- API는 `API_LISTEN_HOST=127.0.0.1`, DB·MinIO 및 선택적 public endpoint/invite base는 loopback으로 제한합니다. 이 명령은 **WSL 로컬 API용**이며 휴대폰/LAN 공개 실행용은 아닙니다. 기존 `dev:api` 경로의 바인딩 기본값은 그대로입니다.
- build/API 원문 로그와 환경값은 출력·저장하지 않습니다. 상태만으로 상세 오류를 알 수 없는 제한이 있습니다. readiness 성공은 Google/OpenAI 기능이나 파일 저장 검증을 뜻하지 않습니다.
- 제어 소켓과 실행 binary는 공유 root `.git/chit-local-dev`의 private 디렉터리에 둡니다. root 설정의 기존 소유권/링크 검사에 더해 root 디렉터리와 `.git`은 현재 사용자 소유이며 그룹/다른 사용자 쓰기가 금지되어야 합니다. 상태 디렉터리는 0700, socket은 0600으로 관리합니다. Go 1.22.5 mise 설치가 있으면 사용하고 없으면 PATH의 go가 필요합니다.
- `port_busy`/`busy`면 기존 실행 담당을 확인하고, `stale_state`면 강제 종료 후 남은 상태인지 사람이 확인해야 합니다. 자동 kill/상태 삭제를 하지 않습니다. `build_failed`/`start_failed`면 Go/의존성, 로컬 DB·MinIO 준비 상태와 설정을 확인하세요. 값을 채팅에 붙이지 마세요.

Pi 에이전트에는 **`chit_local_dev`**를 사용합니다. 매 호출 대상 작업에 대한 UI 승인을 받고, 승인 전에는 설정/제어 상태에 접근하지 않습니다. 승인 대기에는 시간제한이 없고, 거절·취소·오류 시 자동 재시도나 CLI 우회는 하지 않습니다. 시작 중 취소는 새 실행을 정리하지만, **시작 완료된 API는 세션 종료 후에도 유지**되므로 필요 없으면 `stop`을 요청하세요. 새 확장은 TUI reload 또는 같은 worktree의 호스트 세션 재시작 후 노출됩니다.

설정 준비는 `chit_local_env`, 실행 관리는 `chit_local_dev`가 담당하며 스킬은 권한을 부여하지 않습니다. [실행 설계](docs/features/secure-local-dev.md)와 `.harness/skills/local-dev/SKILL.md`를 기준으로 관리합니다. 자동 검증은 합성 설정과 테스트 API 프로세스만 사용하며 실제 프로젝트 API/DB/MinIO/Paseo 연결 성공을 뜻하지 않습니다.

### 실제 외부 기능에 필요한 키

로컬 DB·파일 저장에는 클라우드 비밀값이 필요하지 않습니다. 외부 기능 검증에는 기존 GCP Secret Manager의 **개발용으로 재사용 가능한 키만** 가져옵니다. 프로젝트나 secret 이름이 설정에 있다는 사실만으로 실제 존재·접근 권한·API 사용 가능 여부가 보장되지는 않습니다.

| 로컬 설정 | 출처 / 사용 범위 |
|---|---|
| `DATABASE_URL` | `.env.example`의 localhost PostgreSQL. staging DB URL을 복사하지 않음 |
| `AUTH_TOKEN_SECRET` | 로컬에서 최초 한 번 생성하고 재사용. staging 서명 키를 복사하지 않음 |
| `OBJECT_STORAGE_*` | `.env.example`의 로컬 MinIO 설정. GCS 서명키 불필요 |
| `GOOGLE_PLACES_API_KEY` | 프로젝트 `i-um-488511`의 `i-um-staging-google-places-api-key`; 실제 장소 검색·상세 호출용 |
| `GOOGLE_ROUTES_API_KEY` | 같은 프로젝트의 `i-um-staging-google-routes-api-key`; 실제 경로 호출용 |
| `OPENAI_API_KEY` | 같은 프로젝트의 `i-um-staging-openai-api-key`; 서버 영수증 추출용 (`RECEIPT_OPENAI_MODEL=gpt-4o-mini`) |

실제 조회에서 Google 키는 위 두 secret으로 분리되어 있었습니다. `.env.example`의 `GOOGLE_MAPS_API_KEY`는 공통 키를 쓰는 경우의 fallback이며, 개별 설정이 우선합니다. 기존 프로젝트에는 통합 이름 `i-um-staging-google-maps-api-key`가 없어 이를 그대로 조회하면 실패합니다.

기존에 설치·로그인된 `gcloud`가 있으면 그대로 재사용합니다. CLI가 없을 때만 [공식 Google Cloud CLI 설치 안내](https://cloud.google.com/sdk/docs/install)를 따라 WSL에 준비하고, 인증이 필요한 경우 사용자 터미널에서 로그인합니다. CLI를 `~/.local/google-cloud-sdk`에 설치했다면 해당 디렉터리의 `bin/gcloud`를 직접 실행하거나 PATH에 추가합니다.

```bash
# 기존 인증이 없는 경우에만 로그인합니다.
gcloud auth login --no-launch-browser
# 아래는 값이 아닌 secret 메타데이터만 읽습니다.
gcloud secrets describe i-um-staging-google-places-api-key --project=i-um-488511
gcloud secrets describe i-um-staging-google-routes-api-key --project=i-um-488511
gcloud secrets describe i-um-staging-openai-api-key --project=i-um-488511
```

브라우저 인증 코드는 요청한 터미널에만 입력합니다. 메타데이터 조회와 secret payload 읽기 권한은 별개입니다. 값은 터미널에 출력하지 말고, 권한이 확인된 사용자 환경에서 `gcloud secrets versions access latest --out-file=<보호된 파일>`로 받아 저장소 루트 `.env`의 해당 키만 갱신하세요. 임시 파일도 `0600`으로 보호하고 반영 후 삭제합니다. 기존 `.env` 전체를 덮어쓰거나 키를 Git·채팅·로그에 남기지 않습니다. 일반 에이전트 도구의 비밀파일 접근 차단을 우회하지 않습니다. Pi에서는 위 `chit_local_env` 승인 경로를 사용하고, 사용자 터미널 직접 설정은 사용자가 별도로 선택한 경우에만 수행합니다. 도구 승인 거절·취소 후 에이전트가 자동으로 CLI로 전환하지 않습니다.

**키를 가져오기 위해 `pnpm deploy`를 실행하지 마세요.** 배포 스크립트는 secret 버전 추가 및 Cloud Run 설정 변경을 수행합니다. 로컬 재사용은 기존 secret 읽기만 하며 IAM·결제·API 활성화·배포 변경을 포함하지 않습니다. 로그인/읽기 권한, Google 키 제한, 외부 API 쿼터는 각각 별도로 확인해야 합니다.

## Local DB, Storage and API

```mermaid
flowchart LR
    S[WSL Bash: pnpm commands] --> A[Go API :8080]
    S --> C[Docker Compose: chit]
    C --> D[PostgreSQL :5432]
    C --> M[MinIO :9000 / console :9001]
    A --> D
    A --> M
    D --> V[(db-data)]
    M --> W[(minio-data)]
```

Compose의 기본 프로젝트 이름은 `chit`입니다. 루트와 worktree에서 실행해도 같은 볼륨을 사용하며, 동시에 하나의 checkout에서만 백엔드를 실행합니다. 이전에 다른 프로젝트 이름으로 데이터를 만들었다면 `docker compose ls` / `docker volume ls`로 확인한 **기존 이름을 `COMPOSE_PROJECT_NAME`에 지정**하세요. 새 이름을 사용하면 기존 데이터가 삭제되지는 않지만 다른 볼륨을 보게 됩니다.

샘플은 로컬 DB `ium`, 버킷 `ium-dev-objects`, 로컬 전용 자격 증명을 사용합니다. 이 기존 식별자는 이름 이전 작업 전까지 유지합니다. DB와 MinIO 포트는 기본적으로 WSL loopback에만 게시합니다. iPhone의 API·파일 URL·Metro 연결은 후속 PR3에서 별도 검증합니다.

### 시작과 성공 확인

```bash
# 터미널 A: .env를 로드한 뒤 실행
pnpm dev:infra
docker compose ps -a
```

최초 `pnpm dev:infra` 실행은 PostgreSQL 이미지를 받고, `infra/local/minio.Dockerfile`에 고정된 공식 MinIO·mc 소스로 로컬 이미지를 빌드하므로 수분 이상 걸릴 수 있습니다. 기존 Docker Hub community 이미지는 더 이상 받을 수 없어 이 경로를 사용합니다. 빌드는 작은 `infra/local` 디렉터리만 전송하며 앱 소스나 `.env`를 포함하지 않습니다. [MinIO community 소스](https://github.com/minio/minio)는 현재 유지보수가 중단되어 이 구성은 loopback의 로컬 개발에만 사용합니다. MinIO 빌드용 Go는 Dockerfile 안에 고정되어 있으며, 호스트 API용 Go 버전과 독립적입니다. 소스 pin을 바꾼 뒤에는 `docker compose build minio minio-init`로 다시 빌드합니다.

DB가 `healthy`, MinIO가 실행 중이고 `minio-init`이 **Exited (0)** 이면 준비된 것입니다. init은 비공개 버킷을 생성하며, 최대 30회 연결 시도 후 실패를 반환합니다. 처음 이미지를 받는 동안 기다린 뒤 상태를 확인하세요.

```bash
docker compose exec db pg_isready -U ium -d ium
curl --fail http://localhost:9000/minio/health/ready
pnpm db:migrate
pnpm db:status
pnpm dev:api
```

첫 migration 실행도 고정된 goose 도구를 내려받아 컴파일하므로 수분 걸릴 수 있습니다. migration은 정상 종료하고 status에 `Pending` 없이 각 파일의 적용 시각이 표시되어야 합니다. API 명령은 실행 상태로 유지합니다. MinIO console은 `http://localhost:9001`이며 샘플의 로컬 MinIO 계정으로 버킷을 확인할 수 있습니다.

```bash
# 터미널 B: WSL에서 API 응답 확인
curl --fail http://localhost:8080/health
# {"status":"ok"}
curl --fail http://localhost:8080/ready
# {"checks":{"database":{"status":"ok"},"metadata":{"schema":"initialized","status":"ok"}},"status":"ok"}
```

`/health`는 API 프로세스, `/ready`는 DB 연결과 초기 schema metadata를 확인합니다. 파일 저장소의 성공까지 보장하지 않으므로 위 MinIO readiness와 init 종료 상태도 함께 확인합니다.

**이 결과는 실제 기능 테스트 완료를 뜻하지 않습니다.** 기능 검증은 OpenAPI 계약에 따라 개발 로그인 → 합성 모임/일정/지출 생성·조회 → 정산 금액 확인 → 파일 업로드·열람 내용 확인을 수행합니다. Google 장소 검색·상세·경로와 OpenAI 영수증 분석은 실제 외부 응답까지 별도로 확인해야 합니다. `credential.devSubject`를 사용하는 개발 로그인은 Apple/Kakao 실제 provider 인증이나 iPhone 검증을 대체하지 않습니다. 토큰과 서명 URL을 출력하지 않고, 검증 후에는 자신이 만든 데이터만 정리합니다.

WSL 실제 기능 검증(2026-12-02): 개발 계정 두 개의 모임 생성·초대·참여, 일정/여행·지출 생성·조회, KRW 정산 계산을 확인했습니다. 12,000원 지출은 6,000원 송금, 18,000원 지출은 9,000원 송금으로 검증했습니다. 로컬 MinIO 업로드와 서명 URL의 원본 바이트 일치·익명 접근 403, 실제 Google 경복궁 검색·상세·일정 저장 및 경로 응답, 실제 OpenAI의 한국어 영수증 텍스트 정규화(상호·날짜·KRW 18,000원)도 확인했습니다. 영수증 분석은 합성 PNG와 제공된 OCR 텍스트를 사용했으며 기기 카메라/OCR 검증은 아닙니다. 초안 생성만으로 지출이 생기지 않는 것도 확인했습니다.

MinIO 영수증 첨부 삭제·분석 초안 취소에서 발견한 HTTP 500은, generation이 없는 객체를 삭제 작업에 기록할 때 SQL `NULL`로 전달하도록 수정했습니다. 실제 로컬 PostgreSQL·MinIO HTTP 재검증에서 두 경로 모두 204, 실제 객체 조회 200 → 404, 반복 삭제 204를 확인했습니다. generation이 있는 경우의 값 보존과 실패 시 transaction rollback은 DB 회귀 테스트로 확인했으며, 실제 GCS 삭제 호출은 하지 않았습니다. 재검증의 초안은 분석 완료 fixture이므로 OpenAI 재호출 없이 삭제 경로만 검증했습니다.

생성한 합성 데이터와 객체만 정리했고 기존 데이터·볼륨은 보존했습니다. Apple/Kakao 실제 로그인, iPhone·기기 OCR은 미검증입니다. 수동 장소 생성의 기존 endpoint는 구현상 410 `MANUAL_PLACE_CREATION_DISABLED`를 반환하므로 Google 검색 기반 일정 추가를 사용합니다.

삭제 회귀 검사를 다시 실행하려면 로컬 DB·MinIO가 실행되고 migration이 적용된 상태에서 다음을 실행합니다. 첫 검사는 현재 터미널의 로컬 `DATABASE_URL`을 사용합니다. 두 번째 검사는 클라우드 자격 증명 없이 Compose 샘플의 localhost DB·MinIO와 임시 HTTP 서버를 사용하는 명시적 로컬 전용 검사입니다. 로컬 주소·계정을 변경했다면 해당 테스트 구성을 먼저 확인하세요.

```bash
# 저장소/worktree 루트, Go와 pnpm 사용 가능한 WSL 터미널
pnpm --filter @i-um/api exec go test ./internal/storage -run '^TestReceiptDeletionGeneration$' -count=1 -v
CHIT_LOCAL_RECEIPT_SMOKE=1 pnpm --filter @i-um/api exec go test ./internal/storage -run '^TestLocalReceiptDeletionHTTP$' -count=1 -v
```

명시적인 환경 설정이 없으면 이 두 integration test는 일반 `go test`에서 skip됩니다. 실제 실행 여부는 위 명령의 `PASS`/`SKIP` 출력을 구분해 확인하세요.

| 필요한 작업 | 기존 명령 |
|---|---|
| DB·MinIO 함께 시작 | `pnpm dev:infra` |
| DB만 시작 | `pnpm db:up` |
| MinIO·버킷 초기화만 실행 | `pnpm storage:up` |
| migration 적용 / 조회 | `pnpm db:migrate` / `pnpm db:status` |
| API 실행 | `pnpm dev:api` |

### 종료·재시작과 데이터 보존

API 터미널에서 `Ctrl+C`로 API를 종료한 뒤 다음을 실행합니다. 이름은 `db:down`이지만 **같은 Compose 프로젝트의 DB와 MinIO 모두** 종료하며 named volume은 남깁니다.

```bash
pnpm db:down
# 다음 실행: 같은 .env와 Compose 프로젝트 이름을 사용합니다.
pnpm dev:infra
docker compose ps -a  # 앞의 시작 성공 기준(DB healthy, init Exited 0)을 확인
pnpm db:status
pnpm dev:api
```

재시작 뒤 기존 DB 데이터와 MinIO 객체가 남아 있어야 합니다. 개발 중 생성한 데이터와 console의 기존 객체를 확인하세요. **데이터를 버리고 초기화할 때만** `docker compose down --volumes`를 사용합니다. 이 명령은 DB·MinIO 데이터를 모두 삭제하며 복구를 보장하지 않습니다. `pnpm db:rollback`도 마지막 migration을 되돌리는 별도 작업이므로 일반 종료에 사용하지 않습니다.

### 문제 확인

| 증상 | 확인할 것 |
|---|---|
| Docker daemon 연결 실패 | 선택한 엔진 실행 여부, `docker context show`, Desktop WSL integration 또는 WSL 서비스 권한 |
| Docker 소켓 permission denied | `id -nG`, `getent group docker` 확인. 그룹에 등록됐지만 현재 셸에 없으면 PowerShell에서 `wsl.exe -d Ubuntu -u user`로 새 프로세스를 열고 설정을 다시 로드. 소켓을 `chmod 666`으로 열거나 엔진을 재설치하지 않기 |
| 포트 사용 중 | `ss -lnt`, `docker compose ls`; 기존 프로세스/프로젝트 소유자 확인 |
| init 비정상 종료 | `docker compose logs minio-init minio`; `.env`의 MinIO 키와 기존 볼륨의 설정 확인 후 `pnpm storage:up` 재실행 |
| API DB 연결 실패 / ready 503 | 현재 터미널의 `.env` 로드, DB healthy, `pnpm db:migrate`, `pnpm db:status` |
| 재시작 후 데이터가 안 보임 | `COMPOSE_PROJECT_NAME`과 볼륨 이름이 이전과 같은지 확인; reset부터 실행하지 않기 |

## Run Mobile

WSL/Linux의 구현 checkout 루트에서 실행합니다. 의존성 설치와 기존 공유 root `.env` 및 worktree의 root 연결 symlink가 준비되어 있어야 합니다. 명령은 안전한 경로/소유권/파서/변경 검사를 거쳐 **모바일에 허용된 공개 설정만** Expo 프로세스에 전달하므로 `source .env`가 필요 없습니다. 설정 파일을 만들거나 수정하지 않습니다.

```bash
pnpm dev:mobile
pnpm dev:mobile --clear --port 8082
pnpm dev:mobile --help
```

| 허용된 공개 키 | 누락/빈 값 정책 |
|---|---|
| `EXPO_PUBLIC_API_BASE_URL` | 필수. 비어 있으면 시작 거부. HTTP(S) URL만 허용하며 자격증명·query·fragment는 금지 |
| `EXPO_PUBLIC_AUTH_DEV_MODE` | 선택. 비어 있거나 없으면 앱의 기존 비개발 인증 동작 유지. 값이 있으면 `true`/`false`만 허용 |
| `EXPO_PUBLIC_RECEIPT_OCR_MODE` | 선택. 비어 있으면 실제 OCR, 설정할 경우 `fixture-img-8925`만 허용 |
| `EXPO_PUBLIC_KAKAO_NATIVE_APP_KEY` | 선택. 실제 Kakao 네이티브 로그인에 필요한 public native key |
| `EXPO_PUBLIC_GOOGLE_MAPS_ANDROID_API_KEY` | 선택. Android Maps SDK 전용 public key. 서버 Google 키로 대체하지 않음 |
| `EXPO_PUBLIC_GOOGLE_MAPS_IOS_API_KEY` | 로더에서는 선택, iOS 네이티브 Google 지도 빌드에는 필수. iOS SDK 전용 public key |
| `EXPO_PUBLIC_INVITE_LINK_HOST` | 선택. 앱 링크/associated domain 설정용 host |

**우선순위는 같은 허용 키의 명시적 셸/inline 값 → 공유 파일 값**입니다. 빈 inline 값은 파일 값으로 되돌아가지 않고 비우므로, API URL을 비우면 실패합니다. 나머지 키의 누락/빈 값은 자동 생성·secret 조회·다른 키 fallback 없이 유지합니다. 기존 inline URL override는 아래 예시처럼 계속 사용할 수 있습니다.

`EXPO_PUBLIC_*` 접두사 전체를 전달하지 않습니다. 서버 `OPENAI_API_KEY`, `AUTH_TOKEN_SECRET`, DB/스토리지 자격증명, Google Maps/Places/Routes 키는 Expo 환경에 전달되지 않습니다. 부모 환경도 OS/터미널/SDK 경로 지원 목록과 위 7개 키로 다시 구성하며, `NODE_OPTIONS`, `NODE_PATH`, 임의 Expo 설정과 EAS profile/token 등은 상속하지 않습니다. **`EXPO_NO_DOTENV=1`을 강제**하므로 `apps/mobile/.env*`의 값은 이 명령으로 추가/대체 로드되지 않습니다. 해당 파일 대신 공유 설정 또는 허용된 inline override를 사용하세요.

**모든 EXPO_PUBLIC 값은 앱 번들에서 읽을 수 있는 공개 값**입니다. 서버 비밀키를 넣지 말고 Kakao/Android·iOS Maps 키는 해당 플랫폼·앱 제한을 적용하세요. 실행기는 설정값/환경 dump/원문 준비 오류를 출력하지 않지만, Expo의 QR·터미널 메뉴·로그는 그대로 연결됩니다. 앱 코드가 직접 값을 출력하지 않도록 해야 하며 동일 OS 사용자나 수정된 앱 코드를 격리하는 sandbox는 아닙니다.

`--clear`, `--port`, `--host`, `--scheme`, `--max-workers`, `--go`, `--dev-client`, `--android`, `--ios`, `--web`, `--offline` 등 현재 Expo start의 지원 옵션과 별칭은 전달됩니다 (`--help` 참고). 별도 프로젝트 경로/명령, `--private-key-path`는 허용하지 않습니다. Ctrl+C/종료 신호는 시작한 Expo 자식에 전달하고 종료 코드를 유지합니다. `--android`/`--ios`는 기존 클라이언트를 여는 옵션이지 네이티브 빌드가 아닙니다.

정산 화면에서 첨부한 PNG·WebP 영수증의 가림 결과를 확인하려면 `expo-image-manipulator`가 포함된 development/internal 빌드를 사용하세요.

여행 일정의 `찜한 장소 → 목록 파일 가져오기`는 시스템 파일 선택기를 사용합니다. `expo-document-picker`가 없는 기존 development/internal 빌드는 네이티브 앱을 다시 빌드한 뒤 테스트하세요. Google Takeout 저장 목록 ZIP을 풀고 `Title, URL` 열이 있는 개별 CSV(최대 2MB, 200곳)를 선택합니다. Google 계정 연결이나 공개 목록 URL의 자동 동기화는 필요하지 않습니다.

Apple login은 iOS에서 `expo-apple-authentication`을 사용합니다. Kakao login은 iOS internal/development build에서 `@react-native-seoul/kakao-login` Native SDK를 사용하며, native scheme은 `kakao${EXPO_PUBLIC_KAKAO_NATIVE_APP_KEY}`로 주입됩니다. Expo Go에서는 Native SDK 로그인을 검증할 수 없습니다. 이 명령으로 네이티브 키를 바꿔도 설치된 앱의 native 설정을 다시 빌드하지는 않습니다. Android/iOS 빌드와 EAS/배포, 직접 `pnpm --filter @i-um/mobile start` 경로는 기존 동작을 유지하며 이번 공유 로더의 범위 밖입니다.

에이전트에게 실제 공유 설정 실행 권한을 부여하는 명령은 아닙니다. 현재 승인된 모바일 실행 도구는 없으므로 에이전트의 검증은 합성 파일/가짜 Expo 자식까지입니다. 실제 Expo·Windows/WSL 장치 연결·물리 기기 smoke는 별도 사용자 검증이 필요합니다. 현재 공유 파일 검사기는 Linux/WSL2 전용이며 아래 Simulator URL은 네트워크 참고값이지 macOS 실행 지원 검증이 아닙니다.

### 앱 내 Google 지도 (Android / iOS)

앱 내 장소 검색 지도와 일정 지도는 모두 Google Maps를 사용합니다. 외부 지도 열기/길찾기의 네이버·Google 선택은 유지합니다.

- Android는 `EXPO_PUBLIC_GOOGLE_MAPS_ANDROID_API_KEY`, iOS는 `EXPO_PUBLIC_GOOGLE_MAPS_IOS_API_KEY`를 우선 사용합니다. 기본 권장은 플랫폼별 SDK 키 분리이며 서버 Places/Routes 키는 재사용하지 않습니다.
- 사용자 확인에 따라 현재 EAS `preview` 프로필은 `GOOGLE_MAPS_IOS_USE_ANDROID_KEY=true`로 명시적 공유 모드를 사용합니다. iOS 전용 변수가 없을 때만 Android 변수의 SDK 키를 사용하며 키 값은 저장소에 넣지 않습니다. 이 플래그는 일반 모바일 공개 설정 로더의 허용 키가 아닙니다. **Maps SDK for iOS API 허용과 앱 제한은 별개**이므로 Android 앱으로 제한된 키는 iOS에서 사용할 수 없습니다. 키 제한을 자동 완화하지 않으며, iOS 지도 로드 실패 시 전용 iOS 키를 등록해야 합니다.
- iOS 키에는 **Maps SDK for iOS** API 제한과 앱의 iOS bundle identifier 제한을 적용합니다. Expo `ios.config.googleMapsApiKey`로 네이티브 SDK에 주입됩니다. EAS 환경 동기화도 새 키를 지원하며, iOS EAS 빌드에서 전용 키와 명시적으로 허용된 공유 키 모두 없으면 값 노출 없이 실패합니다.
- 지도 앱의 공유 메뉴에서 칫을 선택하려면 공유 확장이 포함된 Android/iOS 네이티브 빌드를 설치합니다. 로컬 확인에는 합성 장소 이름과 링크를 공유하고, 확인 화면에서 취소하거나 개인 메모에 저장합니다.
- 영수증 OCR 네이티브 모듈 요구사항에 따라 `expo-build-properties`로 **최소 iOS 15.5**를 설정합니다. iOS 15.4 이하에는 설치할 수 없습니다.
- iOS provider 전환과 SDK 키 변경은 **새 development/internal 네이티브 빌드 설치**가 필요합니다. Metro 재시작·OTA 업데이트·Expo Go만으로 검증할 수 없습니다. macOS 로컬 네이티브 빌드에서도 키를 명시적으로 준비해야 합니다.
- 기기에서 기본 지도 가게 탭 → 상세/일정 추가, 지도 이동 → 검색, 일정 상세 → 앱 내 지도 보기, 일정 길게 누르기 → 순서 변경 → 저장/취소를 확인합니다. 길게 누르면 편집 모드가 열리고, 이후 핸들을 드래그합니다. 좌표가 없는 일정은 외부 지도 검색 안내를 표시합니다.
- 이 변경의 Android/iOS 실기기·네이티브 빌드 검증은 아직 수행하지 않았습니다. 실제 키 설정·API 활성화·EAS 동기화·배포는 별도 승인/사용자 작업입니다.

### iOS Simulator

**GitHub Actions에서 개발 로그인과 여행 저장 확인**

공개 저장소에서 [iOS Simulator smoke](https://github.com/twotwobread/chit/actions/workflows/ios-smoke.yml)를 열고 Run workflow에서 검증할 브랜치를 선택합니다. 기본 브랜치에 워크플로가 반영된 뒤 사용할 수 있습니다. develop 대상 PR에서 모바일, Go API, API 계약, 잠금 파일, Maestro 흐름, iOS 검증 스크립트 또는 이 워크플로가 바뀌면 자동으로 실행됩니다.

실행 Summary에서 커밋과 판정을 확인하고 GitHub에 로그인해 증적 ZIP을 내려받으세요. 보관 기간은 7일입니다. `report.md`에 판정이 있고, Maestro 실행 시 `maestro.log`와 `results.xml`, 화면 캡처가 남습니다. 준비 단계에서 실패하면 실행 로그에서 첫 실패 단계를 확인하세요. 취소된 작업에서는 파일이 남지 않을 수 있습니다.

표준 Linux 러너에서 macOS용 API와 goose를 빌드합니다. 표준 Intel Mac 러너에서 임시 PostgreSQL 16에 마이그레이션을 적용하고 로컬 Go API를 실행합니다. Expo Go에서 Apple 개발 계정으로 로그인하고 빈 홈에서 다음 달 10~11일 오사카 여행을 만듭니다. 마이 탭에 다녀온 뒤 홈에서 같은 여행을 다시 확인합니다.

화면과 DB가 모두 통과하고 증적 파일이 있어야 성공입니다. ZIP에서 `home.png`, `review.png`, `created.png`, `reloaded.png`를 순서대로 열어 보세요. `database.txt`의 계정, 활성 세션, 소유 여행 검사가 모두 `t`인지 확인하세요. 외부 Apple·Kakao 인증, 영수증, 실기기 및 배포 빌드는 별도로 검증합니다. 실행 로그와 증적은 공개될 수 있으니 실제 사용자 데이터와 비밀값을 넣지 마세요.

**로컬 Mac에서 API 연결**

```bash
EXPO_PUBLIC_API_BASE_URL=http://localhost:8080 pnpm dev:mobile
```

### Android Emulator

Android Emulator에서 host machine의 localhost는 `10.0.2.2`입니다.

```bash
EXPO_PUBLIC_API_BASE_URL=http://10.0.2.2:8080 pnpm dev:mobile
```

### Physical Device optional

같은 네트워크에 있는 실제 기기에서는 host machine의 LAN IP를 사용합니다. 기기의 `localhost`는 개발 PC가 아니라 기기 자신입니다.

```bash
EXPO_PUBLIC_API_BASE_URL='http://<your-lan-ip>:8080' pnpm dev:mobile
```

위 URL만 바꾼다고 API가 기기에서 접근 가능해지는 것은 아닙니다. 기존 `local:dev`는 API를 `127.0.0.1`에만 바인딩합니다. 이 모바일 명령은 API 바인딩·WSL 포트 전달·방화벽·기존 서버를 자동 변경하지 않습니다. 기기에서 접근할 개발 API와 네트워크 준비는 별도 담당자와 확인하세요. Expo tunnel도 API 접근 경로를 자동으로 열어주지 않습니다.

## Verify

```bash
pnpm verify
```

`pnpm verify`는 다음을 실행합니다.

- `pnpm verify:generated`로 generated artifact 재생성 전/후 checksum 비교
- 배포·로컬 iOS 도구·package script의 기존 Node 테스트
- Go vet와 모바일 ESLint
- Go·모바일 포맷 검사
- Go API 테스트·빌드
- 모바일 테스트와 TypeScript typecheck

Generated artifact가 current source와 drift되거나, regenerated artifact가 server/mobile consumer와 맞지 않으면 실패해야 합니다.

## API 기동과 홈랩 시크릿

로컬에서도 API 시작 전에 `AUTH_TOKEN_SECRET`을 설정하세요. 개발용 OAuth를 켜도 빈 값, 공백, 기본값 `dev-secret-change-me`는 DB 초기화 전에 거부됩니다. 위 로컬 환경 설정 절차로 키를 한 번 생성해 재사용하세요.

홈랩 배포 시 홈랩 팀이 Vault Secrets Operator(VSO)와 Kubernetes 인증으로 아래 Secret을 동기화합니다. API는 시작할 때 환경변수를 읽습니다. Vault 토큰이나 관리자 자격증명을 앱에 전달하지 마세요.

| 대상 | 전달할 값과 권한 |
|---|---|
| API의 `envFrom` → `chit-api-runtime` | 필수 `DATABASE_URL`은 전용 `chit_api` 계정, 서버 인증서의 DNS 이름, `sslmode=verify-full`, `sslrootcert`에 읽기 전용 CA PEM 마운트 경로를 사용합니다. 필수 `AUTH_TOKEN_SECRET`은 환경마다 무작위 32바이트 이상을 생성해 hex로 저장하고 모든 복제본에서 같은 값을 유지합니다. |
| 마이그레이션과 워커 | 각각 별도 Secret에 해당 역할의 `DATABASE_URL`을 둡니다. 마이그레이션 전용 계정은 `chit_migrator`입니다. 배치를 처리하고 종료하는 워커에만 필요 시 `EXPO_PUSH_ACCESS_TOKEN`을 전달합니다. |
| Pod의 `imagePullSecrets` → `chit-ghcr-pull` | `kubernetes.io/dockerconfigjson`의 `.dockerconfigjson`에 비공개 GHCR 읽기 전용 자격증명을 둡니다. 앱 환경변수와 분리합니다. |

Deployment에 `PORT=8080`, `AUTH_ALLOW_DEV_OAUTH=false`를 지정하세요. 활성화한 기능에만 Google Places·Routes 키, `OPENAI_API_KEY`, 파일 저장소 자격증명을 추가하세요. DB 백업 자격증명은 별도 관리합니다.

동기화 때마다 서명 키를 재생성하면 기존 토큰 검증에 실패합니다. 계획된 교체 시 이전 버전을 보존하고 동기화를 확인한 뒤 새 Pod로 교체해 `/ready`와 실제 로그인을 확인하세요. 서명 키가 섞인 복제본에서 요청을 동시에 받지 않도록 전환하세요. 실패 시 안전한 이전 Vault 버전과 대응하는 DB 권한을 복원하고 다시 동기화·재기동하세요. 유출된 키는 복원하지 마세요.

## API 이미지 검증과 비공개 발행

GitHub Actions의 **API image**를 `develop`에서 수동 실행합니다. `commit`에 현재 `develop`의 전체 SHA를 입력합니다. 해당 커밋의 push CI가 성공해야 진행됩니다.

- 기본 실행은 Git에 기록된 `apps/api`로 Linux amd64 이미지를 빌드합니다. 임시 PostgreSQL 16에 Goose 마이그레이션을 적용한 다음 API의 `/health`와 `/ready`가 모두 200인지 확인합니다.
- 비공개 발행을 승인한 경우에만 `publish`를 선택합니다. 소유자가 패키지 설정에서 Private 상태와 해당 저장소의 Actions 쓰기 권한을 먼저 확인해야 합니다. 패키지가 없거나 비공개 상태를 확인할 수 없으면 발행을 중단합니다. 발행 직전에 develop 커밋을 다시 대조하고 발행 후에도 비공개 상태를 확인합니다.
- 성공한 실행의 요약에서 커밋과 `ghcr.io/twotwobread/chit-api@sha256:…`를 대조해 배포 담당자에게 전달합니다. 홈랩은 읽기 전용 자격으로 가져옵니다. 발행만으로 배포 저장소나 클러스터가 변경되지는 않습니다.

## Staging / Internal Deployment

Staging/internal deployment uses `.env.stage` as the local source for deployment inputs. Copy the example file and replace placeholder secret values locally:

```bash
cp .env.stage.example .env.stage
```

Run the full staging flow for real Apple/Kakao login, API deploy, DB migration, smoke checks, EAS preview env sync, and the default iOS internal build. If `.env.stage` leaves `INVITE_BASE_URL` / `EXPO_PUBLIC_INVITE_LINK_HOST` blank, the deploy script uses the Cloud Run URL/host for demo invite links instead of assuming a purchased domain:

```bash
pnpm run deploy stage
# or
pnpm deploy:stage
```

`pnpm deploy stage` is not used because `deploy` is a built-in pnpm command.

Useful scoped runs:

```bash
pnpm run deploy stage --dry-run
pnpm run deploy stage --only api
pnpm run deploy stage --only mobile --platform ios
pnpm run deploy stage --only mobile --platform android
pnpm run deploy stage --only eas-env
```

Do not commit `.env.stage` or paste its secret values into chat, issues, git, or logs. Server-side file upload/opening features use shared `OBJECT_STORAGE_PROVIDER=gcs`, `OBJECT_STORAGE_BUCKET`, `GCS_SIGNING_ACCESS_ID`, and `GCS_SIGNING_PRIVATE_KEY`; the bucket must grant the Cloud Run runtime service account object read/write/delete access.
