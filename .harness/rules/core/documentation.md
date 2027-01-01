# Documentation Ownership

Use when changing documentation, agent process, or a human installation, execution, verification, build, or deployment procedure. Do not load this rule for unrelated implementation work.

## Owners and information flow

| Information | Canonical owner | Consumer |
|---|---|---|
| Agent entry points and always-applicable boundaries | `AGENTS.md` | Agents |
| Agent workflows, policies, rules, checks, and provider behavior | `.harness/` | Agents and generated adapters |
| Executable commands, tool versions, and application behavior | Code, configuration, scripts; OpenAPI and SQL sources for their contracts | Agents; human explanations derived from these sources |
| Product purpose and tradeoffs | [Chit identity](../../../docs/product/identity.md) | Feature planning, design, review, and human introduction |
| Feature requirements and change design | Target feature spec and current user request | Implementation and review |
| Human understanding and hands-on procedures | Root `README.md`, derived from the owners above | People |
| Historical reasoning and implementation plans | Clearly identified design/decision records | Task-specific reference, not automatic current authority |

Flow is agent criteria + verified code/configuration -> human README. README is not an upstream source of agent rules or technical contracts. `.harness` must reference executable sources rather than copying every command or configuration value into another independent source of truth.

## Reader boundaries

- Agents do not read the root README as default implementation context. Read it when editing/reviewing it or validating a human procedure.
- People should be able to perform everyday development using README without interpreting `.harness`.
- Explain the same fact differently for different readers when useful; do not maintain competing rules.
- If essential knowledge exists only in README, verify it against implementation/user intent and repair the appropriate canonical source before deriving the human explanation. Do not promote README text into policy without verification.
- Keep README approachable: explain purpose, prerequisites, execution location, expected result, and failures. Use diagrams for relationships/flows and tables for choices. Do not replace runnable steps with diagrams or links to agent rules.

## Development boundary

- The agreed target development/test environment is Windows with WSL2; iPhone is the initial physical test device, with Android support to follow.
- The miniPC is reserved for production. Follow the [homelab handoff](homelab-handoff.md) for platform ownership and keep host procedures in `homelab-infra`.
- Do not use production API, database, credentials, or cluster as the implicit development/test target. Do not provision or expose production infrastructure as a side effect of documenting local development.
- WSL/container/network/iPhone instructions remain unverified until tested on that environment. Linux shell tests are not evidence of Windows or physical-device success.

## Local backend procedure maintenance

- Derive tool pins from `.tool-versions`, package manager selection from `package.json`, and CI setup from `.github/workflows/ci.yml`. Check locked dependency engines before changing the Node pin; CI must consume the same pin.
- Local lifecycle commands already live in `package.json` and `apps/api/package.json`; reuse them before adding wrappers. `.env.example` must default to local endpoints and require no production credentials for backend smoke.
- Check the active Docker context, existing Compose projects/volumes and port owners before starting services. Reuse one Docker engine; do not silently install another or alter host networking/firewall.
- `compose.yaml` owns the default project name so root and linked worktrees reuse the same data. Preserve existing differently named projects through `COMPOSE_PROJECT_NAME`; never rename/delete volumes automatically. Run only one backend checkout on the default ports at a time.
- Ordinary stop must preserve volumes. Clearly separate volume reset and migration rollback from daily shutdown. Validate PostgreSQL readiness, MinIO bucket initialization, API health/readiness and both DB/object persistence after down/up; `/ready` alone does not verify object storage.

## Naming

- Use `Chit` when identifying the product (for example the README title). Omit the project name in generic rule/skill headings and procedures where the repository context is already clear.
- Do not introduce former product names into explanatory prose. Existing executable IDs, package filters, URLs, app IDs, and resource names must still match reality until a coordinated identifier migration is implemented.
- A naming migration must update consumers, generators, tests, and documentation together; never publish a new command that references a package or skill that has not been renamed.

## Change completion

When a change affects human setup, environment variables, commands, verification, build, or deployment:

1. Update the relevant agent criteria and executable sources as needed.
2. Review and update the corresponding README section in the same PR; record a concrete reason if no README change is needed.
3. Report automated checks separately from Windows/device smoke tests and external deployments. Mark untested paths explicitly.

## Design records and transition

- Organize durable design records by feature/change, never by the tool or skill that authored them. Do not introduce tool-named document directories such as `docs/superpowers/`.
- Small changes need not create a new spec and plan per issue/PR; follow the currently applicable tier policy until its explicit revision.
- A completed plan records the approach at that time; it is not a living operating manual. State whether a document is a current requirement, proposed design, historical record, or superseded reference.
- `docs/features/` and current run-artifact contracts remain authoritative during this transition. The proposed `docs/specs/` and `docs/plans/` migration is deferred to PR 6; update templates, rules, scripts, and references together before adopting it.
