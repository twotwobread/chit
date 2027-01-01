#!/usr/bin/env bash
set -euo pipefail
[[ $GITHUB_REF == refs/heads/develop && $GITHUB_REPOSITORY == twotwobread/chit ]]
[[ $IMAGE == ghcr.io/twotwobread/chit-api && $GITHUB_SHA =~ ^[0-9a-f]{40}$ ]]
export DOCKER_CONFIG
DOCKER_CONFIG=$(mktemp -d)
trap 'rm -r "$DOCKER_CONFIG"' EXIT
check_visibility() {
  local status
  status=$(curl -sS -o "$DOCKER_CONFIG/package.json" -w '%{http_code}' \
    -H "Authorization: Bearer $GH_TOKEN" \
    "$GITHUB_API_URL/users/twotwobread/packages/container/chit-api")
  # GHCR creates new container packages privately. Never update a public package.
  if [[ $status == 404 && $1 == before ]]; then return; fi
  [[ $status == 200 ]] || return 1
  python3 -c 'import json, sys; sys.exit(json.load(sys.stdin).get("visibility") != "private")' < "$DOCKER_CONFIG/package.json"
}
test "$(gh api "repos/$GITHUB_REPOSITORY/git/ref/heads/develop" --jq .object.sha)" = "$GITHUB_SHA"
check_visibility before
printf '%s' "$GH_TOKEN" | docker login ghcr.io -u "$GITHUB_ACTOR" --password-stdin
docker push "$IMAGE:$GITHUB_SHA" | tee "$DOCKER_CONFIG/push.log"
check_visibility after
digest=$(awk '/ digest: sha256:/ {print $3}' "$DOCKER_CONFIG/push.log")
reference="$IMAGE@$digest"
[[ $digest =~ ^sha256:[a-f0-9]{64}$ ]]
printf 'Commit `%s`\n\nPrivate image `%s`\n\nDigest `%s`\n' \
  "$GITHUB_SHA" "$reference" "$digest" >> "$GITHUB_STEP_SUMMARY"
