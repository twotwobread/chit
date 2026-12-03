# 안전한 로컬 API 실행

상태: 구현 설계. 실제 root 설정과 실제 API/DB/MinIO/Paseo 연결은 별도 사용자 승인 실검증 대상.

## 사용자 흐름

- `pnpm local:dev start|status|stop`으로 환경 설정 로드와 로컬 API 생명주기를 함께 관리한다.
- Pi에서는 `chit_local_dev`의 동일 action을 사용자 UI 승인 후 실행한다. 일반 bash가 `.env`를 읽을 권한을 얻는 것은 아니다.
- source 대신 기존 제한된 dotenv 파서를 사용한다. 누락된 설정은 이름만 안내하며 파일 수정/키 조회는 하지 않는다.
- 고정 allowlist 설정만 API 프로세스에 전달하며 부모 셸, 빌드 환경, 임의 명령에는 전달하지 않는다.

## 실행 경계

- Linux/WSL2 전용, API/DB/MinIO는 loopback. `API_LISTEN_HOST=127.0.0.1`을 실행기가 강제하며 기존 직접 API 실행의 기본 주소는 유지한다.
- API는 실행한 checkout의 `apps/api`에서 고정 Go build 명령으로 빌드한다. Go 1.22.5 mise 설치가 있으면 사용하고 아니면 PATH의 go를 사용한다. build는 CGO_ENABLED=0/GOTOOLCHAIN=local과 최소 OS 환경만 받는다.
- 시작 전에 필수 설정·로컬 주소·포트 충돌 확인, build 후 파일 변경 재검사. 실행기가 만든 비자격증명 instance nonce를 API에 전달하고 health/readiness 응답의 X-Chit-Local-Instance와 대조하여 다른 프로세스의 200 응답을 성공으로 오인하지 않는다. 이 헤더는 launcher 모드의 health/ready에만 적용되며 기본 API 계약/응답은 변경하지 않는다. 확인 후에만 running. 인프라/DB migration/배포는 수행하지 않는다.
- 공유 root `.git/chit-local-dev`는 소유자 전용 0700이며 control socket은 0600. 코드/작업 디렉터리 신뢰를 확인하고 같은 checkout만 stop할 수 있다.
- PID 파일로 임의 프로세스를 종료하지 않는다. supervisor가 소유한 API child handle만 종료한다. 동일 UID 악성 코드 방어는 sandbox 범위 밖이다.
- 원문 build/API 로그와 오류는 반환하지 않는다. 상태/boolean/누락 키 이름만 반환. 이 때문에 상세 진단은 별도 사람 작업이 필요할 수 있다.
- UI 대기는 무기한, 실제 build/start/probe는 제한 시간과 취소 신호를 사용한다. 성공한 서버는 세션 종료와 무관하게 유지되며 명시적 stop으로 종료한다.
- 이미 실행 중인 서버는 start를 반복해도 설정을 재로드하지 않는다. 변경 반영은 stop/start.

## 검증

- 설정 allowlist, 누락 이름만 반환, remote endpoint/host query override 거부, 부모 환경 불변.
- UI 전 접근 0, 거절/취소/다른 cwd/추가 인자 거부, 무기한 대기와 늦은 승인 무효화.
- 임시 private socket+가짜 API로 start/status/stop, 다른 checkout 거부, port 충돌, build/ready 실패, 취소 정리.
- 임시 Git root와 합성 설정/작은 Go API로 CLI의 실제 detached supervisor start/status/stop 검증. 실제 프로젝트 설정/서비스를 사용하지 않는다.

## 제한

실제 WSL/장치/DB/MinIO/외부 API 기능 smoke는 합성 테스트와 별개다. 서버 프로세스 메모리/환경변수에는 API가 사용할 값이 존재하며 동일 OS 사용자에게서 격리하는 도구가 아니다. SIGKILL/OS 장애 뒤 남은 socket/build 디렉터리는 자동 제거하지 않는다. 포트 충돌·stale 상태는 사용자가 실행 담당과 확인한다. 기존 다른 worktree/서비스를 자동으로 종료하거나 root 설정을 수정하지 않는다.
