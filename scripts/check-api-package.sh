#!/usr/bin/env bash
# Check access before spending build minutes, and again on either side of push.
set -euo pipefail
phase=${1:?expected before or after}
[[ $phase == before || $phase == after ]]
response=$(mktemp)
trap 'rm "$response"' EXIT
status=$(curl -sS -o "$response" -w '%{http_code}' \
  -H "Authorization: Bearer $GH_TOKEN" \
  "$GITHUB_API_URL/users/twotwobread/packages/container/chit-api")
case "$status" in
  200)
    if ! python3 -c 'import json, sys; sys.exit(json.load(sys.stdin).get("visibility") != "private")' < "$response"; then
      echo '::error::GHCR package visibility is not confirmed private.'
      exit 1
    fi
    echo 'Confirmed private GHCR package.'
    ;;
  404)
    # New GHCR packages default to private. Missing visibility after push is fatal.
    if [[ $phase == after ]]; then
      echo '::error::GHCR package not visible after push.'
      exit 1
    fi
    echo 'No visible package yet. Initial publication requires GHCR creation permission.'
    ;;
  *)
    echo "::error::Package lookup failed (HTTP $status, $phase push). Check package Actions access for twotwobread/chit."
    exit 1
    ;;
esac
