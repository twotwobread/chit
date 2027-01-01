# Contract: workspace.prepare

## Purpose

Ensure feature-start work runs in the correct isolated workspace before any run artifacts, specs, plans, implementation files, or PR changes are written.

## Inputs

- User request or issue/spec identifier.
- Current git checkout state.
- `.harness/rules/core/worktree.md`.

## Output

No canonical run artifact is required before this phase completes. The phase output is the selected working directory and branch:

- A task-owned linked worktree registered in Paseo, or a repository-local linked worktree under `.worktrees/*`.
- Record the Paseo workspace ID when applicable.

## Required behavior

- Do not write run artifacts, specs, plans, or implementation changes in the repository root checkout.
- Keep repository root on `develop` for sync/management only.
- Follow `.harness/rules/core/worktree.md` for creation and cleanup; do not call `git worktree add` directly.
- If the repository root has working-tree changes, stop and ask before moving or overwriting anything.
- After entering the selected worktree, re-run:
  - `git status --short`
  - `git branch --show-current`
  - `git rev-parse --show-toplevel`

## Done conditions

- Current working directory is a linked worktree accepted by `pnpm harness:check-worktree-isolation`.
- The selected branch is explicit.
- The repository root retains any unrelated edits and stays on `develop`.
- No unrelated user changes were moved, overwritten, or discarded.
