
<!--
GENERATED FILE. DO NOT EDIT.

Source:
.harness/rules/core/worktree.md

To modify this adapter:
edit the source file, then run:
pnpm harness:sync
-->

# Worktree ownership

Keep the main checkout on develop for management. Give each independent developer task one branch, one linked worktree and one PR. Keep the spec and implementation together. Reuse that workspace for fixes. One writer per path. A separate verifier checks the pinned commit without modifying the developer's files. Isolate test ports, databases and build outputs when running in parallel.

## Start

From the main checkout, fetch origin and compare Git worktrees, active Paseo workspaces (including background), agents and open PRs. Never move unrelated edits. Resume a matching task before creating anything. For new Paseo work use the original Chit checkout, with no per-task clone:

```sh
git fetch origin develop
git worktree list
paseo workspace ls --background --json
paseo workspace create --path "$PWD" --isolation worktree --mode branch-off \
  --base origin/develop --new-branch feature/F-042-example \
  --worktree-slug f042-example --title "Chit #42" --background --json
```

Substitute the task's branch, slug and title. Record workspaceId, returned cwd, owner, branch, base SHA and PR in the handoff. Assign the developer that exact cwd. Verify Git status, branch, common Git directory against the main checkout and run `pnpm harness:check-worktree-isolation` there. Never copy secrets. Paseo paths do not inherit the legacy helper's environment link.

Outside Paseo or when the local environment link is required, use `.pi/bin/worktree-create F042 example` under the main checkout (.worktrees/). For docs use `.pi/bin/worktree-create docs example --branch docs/example --path docs-example`. Never invoke git worktree add directly.

## Finish and recover

After merge and post-merge CI, and on recovery, reconcile recorded IDs with Git and Paseo. Confirm merged PR and inclusion in origin/develop, no open PR on that branch, no active owner, and exact path, branch and HEAD. Preserve handoffs and evidence outside the worktree. Check tracked, untracked and ignored files. Defer on unknown state, edits, unpreserved local data or pending verification. Never archive the root or another task.

From the main checkout run `paseo workspace archive <workspaceId> --json` for the finished workspace. Recheck both lists. If the linked checkout remains, recheck ownership and cleanliness and run `git worktree remove <exact-path>` without force. For Git-only workspaces use that same removal after checks. Record the outcome or reason for deferral and retry on recovery. Issue status alone does not prove a workspace is safe to remove.
