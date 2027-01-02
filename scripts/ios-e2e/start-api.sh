#!/usr/bin/env bash
# Only for the ephemeral GitHub-hosted Mac. No persistent database or cloud access.
set -euo pipefail
: "${RUNNER_TEMP:?}" "${GITHUB_ENV:?}"
bin="$RUNNER_TEMP/ios-bin"
if ! test -x "$(brew --prefix postgresql@16)/bin/initdb"; then
  HOMEBREW_NO_AUTO_UPDATE=1 brew install postgresql@16
fi
pg="$(brew --prefix postgresql@16)/bin"
export PATH="$pg:$PATH"
echo "$pg" >> "$GITHUB_PATH"
data="$RUNNER_TEMP/chit-pg"
initdb -D "$data" -U postgres --locale=C -E UTF8 -A trust >/dev/null
pg_ctl -D "$data" -l "$RUNNER_TEMP/postgres.log" -o "-h 127.0.0.1 -p 55432 -k $RUNNER_TEMP" -w start
export PGHOST=127.0.0.1 PGPORT=55432 PGDATABASE=chit
psql -X -U postgres -d postgres -v ON_ERROR_STOP=1 <<'SQL'
CREATE ROLE chit_migrator LOGIN;
CREATE ROLE chit_api LOGIN;
CREATE DATABASE chit;
REVOKE ALL ON DATABASE chit FROM PUBLIC;
GRANT CONNECT ON DATABASE chit TO chit_migrator, chit_api;
\connect chit
CREATE EXTENSION pgcrypto;
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE, CREATE ON SCHEMA public TO chit_migrator;
GRANT USAGE ON SCHEMA public TO chit_api;
ALTER DEFAULT PRIVILEGES FOR ROLE chit_migrator IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO chit_api;
ALTER DEFAULT PRIVILEGES FOR ROLE chit_migrator IN SCHEMA public
  GRANT USAGE ON SEQUENCES TO chit_api;
SQL
"$bin/goose" -dir apps/api/migrations postgres "postgres://chit_migrator@$PGHOST:$PGPORT/chit?sslmode=disable" up
psql -X -U chit_migrator -v ON_ERROR_STOP=1 -c 'REVOKE ALL ON goose_db_version FROM chit_api; REVOKE ALL ON SEQUENCE goose_db_version_id_seq FROM chit_api'
export DATABASE_URL="postgres://chit_api@$PGHOST:$PGPORT/chit?sslmode=disable"
export API_LISTEN_HOST=127.0.0.1 PORT=8080 AUTH_ALLOW_DEV_OAUTH=true
AUTH_TOKEN_SECRET="$(openssl rand -hex 32)"
export AUTH_TOKEN_SECRET
"$bin/api" > "$RUNNER_TEMP/api.log" 2>&1 &
api_pid=$!
curl --retry 20 --retry-connrefused --retry-delay 1 -fsS http://127.0.0.1:8080/ready
kill -0 "$api_pid"
