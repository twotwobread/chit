// Canonical directories are independent of the names exposed by each runtime.
export const skillMappings = ['local-dev', 'local-env', 'staging-deploy'].map((name) => ({
  source: `.harness/skills/${name}/SKILL.md`,
  targets: ['.pi', '.claude', '.agents'].map((runtime) => `${runtime}/skills/chit-${name}/SKILL.md`),
}));
