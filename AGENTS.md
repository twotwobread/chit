# Agent Kernel

This repository uses `.harness` as the source of truth for agent workflows, contracts, policies, providers, checks, rules, run artifacts, and canonical skills.

`.pi`, `.claude`, and `.agents` are runtime adapter/install surfaces. If an adapter conflicts with `.harness`, follow `.harness`.

## Project map

```text
./
├── apps/
│   ├── mobile/              # Expo/React Native app
│   └── api/                 # Go API server
├── packages/api-contract/   # OpenAPI contract + generated TS client
├── docs/
│   ├── product/             # product identity and scenario roadmap
│   ├── features/            # promoted feature specs/review artifacts
│   └── decisions/           # decision history; not default implementation context
├── .harness/                # provider-neutral workflow kernel
├── .pi/                     # Pi adapter
├── .claude/                 # Claude adapter
└── .agents/                 # common agent adapter
```

## Always follow

- Keep default context small; read task-specific rules only when needed.
- Root `README.md` is human-facing derived guidance, not default agent context or an upstream rule source. For documentation/procedure changes, follow `.harness/rules/core/documentation.md`.
- Develop and test on Windows + WSL2. For production homelab work, follow the [infrastructure handoff](.harness/rules/core/homelab-handoff.md) to the `homelab-infra` Coordinator.
- Read `.harness/manifest.yaml` and the relevant workflow before non-trivial process work.
- Use `.harness/workflows` for phase order.
- Use `.harness/contracts` for phase input/output/done conditions.
- Use `.harness/policies` for route, tier, provider, rulepack, check, and approval selection.
- Use `.harness/rules` for canonical agent/project rule bodies.
- Use `.harness/checks` for executable verification descriptors.
- Do not edit generated adapter skill/rule copies directly; edit `.harness/skills` or `.harness/rules` and run `pnpm harness:sync`.
- Blocking checks must pass before PR creation unless the user explicitly accepts the risk.

## Source of truth

- Agent process: `.harness/`.
- Product direction: read [Chit identity](docs/product/identity.md) before feature prioritization, UX, or behavior changes. Use [the roadmap](docs/product/roadmap.md) for scenarios and planned work. Verify shipped behavior against code.
- Feature behavior: target `docs/features/<id>.md` or the user request.
- API contract: `packages/api-contract/openapi.yaml`.
- DB schema changes: `apps/api/migrations/` and generated `apps/api/schema.sql`.
- SQL queries: `apps/api/queries/` and generated `apps/api/internal/db/`.
- Mobile brand/design: `docs/features/0341-chit-brand-design-system.md`.
- Mobile design tokens: `apps/mobile/lib/design/theme.ts`.
- Shared mobile primitives: `apps/mobile/lib/design/components.tsx`.
- Decision records are history, not current implementation truth.

## Entry points

- Before edits, select one isolated worktree per developer and PR via `.harness/rules/core/worktree.md`. Reuse it through fixes and verification.
- Feature/bugfix/debug: follow `.harness/workflows/feature-start.yml` with its contracts and policy-selected providers. For spec/plan-only requests, stop after the requested artifact and required reviews.
- Docs/rules cleanup: follow `.harness/workflows/docs-cleanup.yml` and `.harness/rules/phase/docs-cleanup.rules.md`.
- PR lifecycle: follow `.harness/workflows/pr-lifecycle.yml` and `.harness/rules/phase/pr-lifecycle.rules.md`.
- Staging/internal deploy: use the current agent's `chit-staging-deploy` adapter, generated from `.harness/skills/staging-deploy/SKILL.md`.

## Run policy summary

- Runs start as a pending envelope; triage decides whether to clarify, investigate, implement, or block.
- Tier selection happens after enough scope evidence exists.
- Lightweight work keeps artifacts minimal.
- Normal work adds spec/plan/evaluation artifacts.
- Strict work adds explicit review, check evidence, and private provider state when needed.

## Completion

Report what changed, what was verified, manual smoke/deploy status when relevant, and remaining gaps or risks. When human setup/run/test/build/deploy procedures change, review README in the same PR and report the update or why none is needed.
