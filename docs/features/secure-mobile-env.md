# Shared mobile public settings for Expo start

Status: implementation requirement for the root `pnpm dev:mobile` command. Actual shared-root/device smoke is not claimed; synthetic fixtures only.

## Scope

A fixed Node launcher discovers the shared root using the existing repository resolver and reads it using unchanged `openLocalDocument` parser/path/ownership/alias/snapshot checks. It starts the installed Expo CLI with `start` in `apps/mobile`, never a user-selected executable/project. No configuration writes, secret providers, API/env tool changes, server management, migrations, native builds, EAS or deployment.

## Environment boundary

Explicit public names, verified from `.env.example`, `apps/mobile/app.config.ts` and app code:
- `EXPO_PUBLIC_API_BASE_URL`
- `EXPO_PUBLIC_AUTH_DEV_MODE`
- `EXPO_PUBLIC_RECEIPT_OCR_MODE`
- `EXPO_PUBLIC_KAKAO_NATIVE_APP_KEY`
- `EXPO_PUBLIC_GOOGLE_MAPS_ANDROID_API_KEY`
- `EXPO_PUBLIC_INVITE_LINK_HOST`

Allowlisted inline/inherited values override shared file values to preserve existing user commands; an explicit empty value clears rather than falls back. File itself is still required. API URL must be nonempty HTTP(S), without credentials/query/fragment. Optional values may be empty or absent, preserving existing app behavior. Nonempty auth mode must be true/false and OCR mode fixture-img-8925. No fallback from server Google keys to Android.

Child environment is rebuilt from explicit OS/terminal/SDK-path names plus these six keys. No prefix-wildcard public values, server secrets, NODE_OPTIONS/NODE_PATH or arbitrary Expo/EAS flags are inherited. `EXPO_NO_DOTENV=1` is forced so Expo config/Metro dotenv loading cannot refill stripped keys from app files. Public client config is not secret storage and becomes bundle material. Trusted same-UID code/HOME/PATH is not sandboxed.

## CLI lifecycle

Preserve supported pinned Expo start flags/aliases and terminal IO for QR/menus. Reject arbitrary project/command and private signing-key path arguments. Retain child handle, forward INT/TERM/HUP, propagate exit code/signal, and escalate only that child on shutdown timeout. Setup/spawn errors are fixed generic messages; the wrapper never dumps values. Expo/app own terminal output remains normal, so application logging discipline still matters.

## Verification boundary

Synthetic environment/parser/argv tests plus fake Expo processes cover secrets/public wildcard exclusion, optional/required/empty override policy, unchanged settings, snapshot change refusal, fixed argv/cwd, setup/spawn errors, exit codes and signals. The actual installed Expo env loader is tested only on temp fake project dotenv files with forced disabling. No actual Expo start, shared root inspection, API/DB/MinIO changes, cloud access or new agent tool is permitted by this feature. README derives procedure and limitations from these sources.

Physical-device localhost/LAN/WSL access remains a separate setup. Existing local:dev loopback restriction is unchanged. Direct package start, native and deployment workflows do not gain this loader. Linux/WSL2 support is inherited from the existing protected document checks.
