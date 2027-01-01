#!/usr/bin/env bash
set -euo pipefail
[[ $GITHUB_REF == refs/heads/develop && $GITHUB_REPOSITORY == twotwobread/chit ]]
[[ $IMAGE == ghcr.io/twotwobread/chit-api && $GITHUB_SHA =~ ^[0-9a-f]{40}$ ]]
export DOCKER_CONFIG
DOCKER_CONFIG=$(mktemp -d)
trap 'rm -r "$DOCKER_CONFIG"' EXIT
test "$(gh api "repos/$GITHUB_REPOSITORY/git/ref/heads/develop" --jq .object.sha)" = "$GITHUB_SHA" || {
  echo "::error::develop moved since dispatch."
  exit 1
}
bash scripts/check-api-package.sh before
printf '%s' "$GH_TOKEN" | docker login ghcr.io -u "$GITHUB_ACTOR" --password-stdin
docker push --platform linux/amd64 "$IMAGE:$GITHUB_SHA" | tee "$DOCKER_CONFIG/push.log"
bash scripts/check-api-package.sh after
digest=$(awk '/ digest: sha256:/ {print $3}' "$DOCKER_CONFIG/push.log")
reference="$IMAGE@$digest"
[[ $digest =~ ^sha256:[a-f0-9]{64}$ ]]
printf 'Commit `%s`\n\nPrivate image `%s`\n\nDigest `%s`\n' \
  "$GITHUB_SHA" "$reference" "$digest" >> "$GITHUB_STEP_SUMMARY"
