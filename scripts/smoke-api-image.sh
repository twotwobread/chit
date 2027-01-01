#!/usr/bin/env bash
# Exercise the exact local image against a disposable, migrated PostgreSQL.
set -euo pipefail
image=${1:?expected local image}
db=
api=
cleanup() {
  if [[ -n $api ]]; then docker rm --force "$api" >/dev/null; fi
  if [[ -n $db ]]; then docker rm --force -v "$db" >/dev/null; fi
}
trap cleanup EXIT
db=$(docker run -d -p 127.0.0.1::5432 -p 127.0.0.1::8080 \
  -e POSTGRES_PASSWORD=smoke_only postgres:16-alpine)
port=$(docker port "$db" 5432/tcp)
for _ in {1..30}; do
  if docker exec "$db" pg_isready -h 127.0.0.1 -U postgres >/dev/null; then break; fi
  sleep 1
done
(
  cd apps/api
  CGO_ENABLED=0 go run github.com/pressly/goose/v3/cmd/goose@v3.24.1 \
    -dir migrations postgres "postgres://postgres:smoke_only@$port/postgres?sslmode=disable" up
)
docker exec -i "$db" psql -X -U postgres -v ON_ERROR_STOP=1 <<'SQL'
CREATE ROLE chit_api LOGIN PASSWORD 'api_smoke_only';
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO chit_api;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO chit_api;
REVOKE ALL ON goose_db_version, goose_db_version_id_seq FROM chit_api;
SQL
AUTH_TOKEN_SECRET=$(openssl rand -hex 32)
export AUTH_TOKEN_SECRET
api=$(docker run -d --network "container:$db" --cap-drop ALL --security-opt no-new-privileges \
  -e AUTH_TOKEN_SECRET -e AUTH_ALLOW_DEV_OAUTH=false -e PORT=8080 \
  -e DATABASE_URL='postgres://chit_api:api_smoke_only@127.0.0.1:5432/postgres?sslmode=disable' "$image")
unset AUTH_TOKEN_SECRET
address=$(docker port "$db" 8080/tcp)
for path in health ready; do
  status=$(curl --silent --show-error --max-time 8 --retry 5 --retry-connrefused \
    --retry-delay 1 --output /dev/null --write-out '%{http_code}' "http://$address/$path")
  echo "/$path $status"
  [[ $status == 200 ]]
done
