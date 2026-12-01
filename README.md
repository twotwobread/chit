# Chit

칫(Chit)은 모임의 일정과 공통 지출·정산을 한 흐름으로 이어주는 Ledger × Memory 앱입니다. 핵심 방향은 Event-first + 모임-backed이며, 브랜드 문장은 “기록은 정확하게, 기억은 다정하게.”입니다.

## 이 문서의 역할과 정리 상태

이 README는 사람이 프로젝트를 이해하고 직접 실행하기 위한 안내입니다. 명령·설정과 에이전트 작업 기준을 확인한 뒤 설명에 반영하며, 에이전트 규칙의 원본으로 사용하지 않습니다.

개발·테스트 환경은 **Windows + WSL2**, 초기 앱 확인 기기는 **iPhone**을 기준으로 정리하고 있습니다. 미니PC Kubernetes는 운영 전용이며, 고가용성·인프라 구성은 별도 `ai-homelab` 프로젝트의 범위입니다. 로컬 테스트에 운영 API·DB·자격 증명을 사용하지 않습니다.

**로컬 백엔드는 실제 Windows/WSL2에서 DB·MinIO·migration·API health/ready와 종료 후 데이터 보존을 확인했습니다.** iPhone 개발 빌드·Metro·기기 네트워크는 아직 검증하지 않았으며 후속 PR3에서 다룹니다. 전체 README 통합은 PR4 예정이고, iOS Simulator 절차는 Mac이 있는 경우에만 해당합니다.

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
# .env가 없을 때만 복사합니다.
if [ ! -e .env ]; then cp .env.example .env; fi
# 로컬 서명 키 생성: 출력값을 .env의 AUTH_TOKEN_SECRET= 뒤에 저장합니다.
node -p "require('node:crypto').randomBytes(32).toString('hex')"
```

DB·MinIO·API health/ready에는 Google·Apple·OpenAI 등의 실제 키가 필요하지 않습니다. 샘플의 외부 연동 키는 비워 두며, 해당 기능을 테스트할 때만 별도로 채웁니다. `AUTH_ALLOW_DEV_OAUTH=true`는 로컬 개발 로그인용입니다. `.env`와 생성한 서명 키를 Git·이슈·채팅에 올리지 않습니다.

Feature worktree는 루트 `.env`를 공유합니다. 저장소 helper `.pi/bin/worktree-create`가 기존 루트 `.env`를 자동 연결하며, 루트에서 `.env`를 나중에 만들었다면 다음으로 보정합니다.

```bash
# 저장소 루트에서 실행; 기존 파일/링크는 덮어쓰지 않습니다.
.pi/bin/worktree-post-create .worktrees/<worktree-name>
```

Go API와 migration은 `.env`를 자동으로 읽지 않습니다. **각 WSL 터미널에서** 실행 전에 로드합니다. Bash로 읽는 파일이므로 공백이 포함된 값은 따옴표로 감싸세요.

```bash
set -a
source .env
set +a
```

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
| 포트 사용 중 | `ss -lnt`, `docker compose ls`; 기존 프로세스/프로젝트 소유자 확인 |
| init 비정상 종료 | `docker compose logs minio-init minio`; `.env`의 MinIO 키와 기존 볼륨의 설정 확인 후 `pnpm storage:up` 재실행 |
| API DB 연결 실패 / ready 503 | 현재 터미널의 `.env` 로드, DB healthy, `pnpm db:migrate`, `pnpm db:status` |
| 재시작 후 데이터가 안 보임 | `COMPOSE_PROJECT_NAME`과 볼륨 이름이 이전과 같은지 확인; reset부터 실행하지 않기 |

## Run Mobile

Expo 앱은 API base URL을 `EXPO_PUBLIC_API_BASE_URL`에서 읽습니다.
코드에 `localhost`를 고정하지 않습니다.

F-005/F-007 auth 화면은 다음 public env를 사용합니다.

```bash
export EXPO_PUBLIC_AUTH_DEV_MODE=true                 # local/internal smoke only
export EXPO_PUBLIC_KAKAO_NATIVE_APP_KEY='<native-key>' # real iOS Kakao Native SDK flow; do not commit the value
```

Apple login은 iOS에서 `expo-apple-authentication`을 사용합니다. Kakao login은 iOS internal/development build에서 `@react-native-seoul/kakao-login` Native SDK를 사용하며, native scheme은 `kakao${EXPO_PUBLIC_KAKAO_NATIVE_APP_KEY}`로 주입됩니다. Expo Go에서는 Native SDK 로그인을 검증할 수 없습니다.

### iOS Simulator

```bash
EXPO_PUBLIC_API_BASE_URL=http://localhost:8080 pnpm dev:mobile
```

### Android Emulator

Android Emulator에서 host machine의 localhost는 `10.0.2.2`입니다.

```bash
EXPO_PUBLIC_API_BASE_URL=http://10.0.2.2:8080 pnpm dev:mobile
```

### Physical Device optional

같은 네트워크에 있는 실제 기기에서는 host machine의 LAN IP를 사용합니다.

```bash
EXPO_PUBLIC_API_BASE_URL=http://<your-lan-ip>:8080 pnpm dev:mobile
```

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
