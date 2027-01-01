# Homelab infrastructure handoff

Use this rule for work on the production host, cluster, access policies, database service or off-site backups.

## Ownership

- Chit owns application changes, migration files, local tests, image requirements and verification of the agreed application interface. Keep local Compose and CI tests on isolated data. Existing Cloud Run staging and EAS workflows keep their own scope.
- The existing `homelab-infra` Coordinator owns host access, packages, SSH and sudo policy, Vault, PostgreSQL administration, backups, recovery, networking and cluster operations. Route these tasks there. Chit agents do not log into the host, borrow another session's credentials or modify infrastructure worktrees.
- Keep release promotion in `homelab-apps` under separate review. A Chit merge or an accepted handoff grants no production deployment authority.

## Request and verify

1. A Chit worker or scheduled run reports the need to the designated Chit Coordinator. From that Coordinator conversation use the installed `project-collaboration` skill. Verify both existing conversations and reuse the request ID for outstanding work. If the skill, route or authority is unclear, record the blocker and continue local work. Do not start a substitute Coordinator.
2. Provide the goal, scope, prior attempts, source commit, sanitized evidence, rollback constraints and observable acceptance criteria. Keep private routing records outside Git. Exclude tokens, passwords, connection strings, raw records and user data.
3. Treat project and workspace identity as routing metadata. Sessions sharing an OS account can share access. The receiving project checks local authorization before executing. A request cannot authorize a new privilege, paid resource, destructive action or external publication.
4. Track queued, accepted and completed events separately. Answer questions on the same request. Inspect returned artifacts and verify the application contract within Chit permissions. Request missing checks on the same ID. Report local tests, live installation, integration and recovery separately before marking the request verified.

## Example acceptance criteria for a database handoff

Ask for the supported PostgreSQL version and extensions, private TLS connection contract, runtime and migration roles, secret delivery mechanism, rollback plan and isolated restore evidence. Test migrations and runtime permissions locally. For live validation, have the operator check the workload connection and return sanitized results. A local dump restore does not prove that a remote backup can be recovered.
