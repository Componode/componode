# Contracts: CI Automation Quick Wins

**Spec**: [../spec.md](../spec.md)
**Data model**: [../data-model.md](../data-model.md)

These contracts are internal repository automation interfaces. They are not
product HTTP APIs and do not require `docs/openapi.yaml` regeneration.

## Dependency metadata detector

### `scripts/ci/detect-dependency-metadata-changes.mjs`

CLI shape:

```bash
node scripts/ci/detect-dependency-metadata-changes.mjs \
  --event-name pull_request \
  --base-sha <base-commit> \
  --head-sha <head-commit>
```

Outputs:

| Output | Meaning |
|---|---|
| `required` | `true` when audit must run, otherwise `false` |
| `files` | newline-separated changed files for audit evidence/debugging |

Behavior:

- push/schedule/non-PR events emit `required=true`
- pull requests diff `--no-renames --name-only <base>...<head>`
- any package manifest, lockfile, pnpm workspace/config metadata, or related
  dependency metadata path emits `required=true`
- a known diff with none of those paths emits `required=false`
- inability to compute/read the diff emits `required=true` and exits zero in
  output-producing mode so CI remains fail-closed rather than silently
  skipping audit; malformed invocation still exits nonzero
- logs paths and reasons only; never logs credentials

## Desktop shard file resolver

### `scripts/ci/playwright-desktop-shard-files.mjs`

CLI shape:

```bash
node scripts/ci/playwright-desktop-shard-files.mjs \
  --index 1 \
  --count 3
```

Behavior:

- scans `playwright/tests/**/*.spec.ts`
- normalizes paths to forward slashes relative to `playwright/`
- assigns every file exactly once across `count` shards
- prints the files for the requested one-based shard index, one per line
- exits nonzero for invalid index/count or when no files are assigned

Coverage contract:

```text
allShards disjoint union == all .spec.ts files
```

The resolver does not filter by test title, grep, timing outcome, or changed
files. It is a distribution mechanism, not test selection.

## CI workflow contract

### `ci-config`

- preserves existing backend and Playwright matrix outputs
- adds `dependency-audit-required`
- uses sufficient git history for PR diffs
- never gates or skips test lanes; it only emits configuration data

### `static-build-docs`

- depends on `ci-config`
- runs `pnpm audit --prod --audit-level=high` only when
  `dependency-audit-required == 'true'`
- still runs validators, CI-script tests, lint, typecheck, build, docs checks,
  and docs build regardless of audit relevance

### All CI jobs

Every job in `.github/workflows/ci.yml` has an explicit timeout no looser
than 15 minutes. Existing aggregate job names and required check names remain
unchanged.

### `backend-integration`

Before testcontainers start, each lane explicitly pulls the PostgreSQL image
used by `packages/backend/test/helpers/testcontainers.ts`. The workflow string
and helper string are cross-checked by the CI-speed validator.

## Docker cache contract

Reusable identities and cache scopes:

| Target/identity | Image | Cache scope |
|---|---|---|
| `app` | `componode-pw/app:local` | `componode-pw-app` |
| `agent` | `componode-pw/agent:local` | `componode-pw-agent` |
| mocks | `componode-pw/mocks:local` | `componode-pw-mocks` |
| `runner` | `componode-pw/runner:local` | `componode-pw-runner` |

Read/write matrix:

| Lane | Event/ref | cache-from | cache-to |
|---|---|---|---|
| e2e-desktop shard 1 | push to `main` | yes | yes |
| e2e-desktop shard 1 | pull request or `release/**` | yes | no |
| e2e-desktop shards 2+ | all events | yes | no |
| e2e-browser-smoke | all events | yes | no |

The cache-write expression may evaluate to an empty string for non-writers;
resolved Buildx behavior treats that as no cache exporter. No lane pushes or
pulls reusable images to/from a registry.

## Compose mocks image contract

- all eight mock services use `componode-pw/mocks:local`
- `mock-github` is the single canonical build carrier for the shared mocks
  image
- the other mock services have no independent `build` sections while their
  runtime commands/environment/aliases/healthchecks remain distinct
- `docker compose config --images` continues to report the shared image for
  prebuilt-image verification
- application, agent, and runner images remain separate identities

## Teardown contract

`pnpm e2e:down` and automated lane cleanup invoke Compose down with a zero
stop timeout for the disposable workload:

```text
docker compose ... down -v --remove-orphans --timeout 0
```

The workload project-name safety guard and prohibition on prune operations
remain unchanged. Debug-retained stacks are not torn down until explicit
cleanup.

## Dependabot contract

Every update entry has `rebase-strategy: disabled`.

npm:

- development minor/patch updates remain grouped
- production minor/patch updates are grouped together
- production and development major updates remain separate/ungrouped

GitHub Actions:

- minor/patch updates are grouped so coupled action updates can move together
- major updates remain separate/ungrouped

Docker base-image entries retain their existing cadence, labels, and ignore
rules. No dependency ecosystem is disabled.

## Daily audit workflow contract

`.github/workflows/dependency-audit.yml`:

- triggers on a daily schedule and `workflow_dispatch`
- runs on the default branch context
- uses `contents: read` or narrower effective permissions
- uses SHA-pinned actions consistent with repository policy
- does not install node_modules
- runs exactly the production high-severity audit command:
  `pnpm audit --prod --audit-level=high`

This workflow is advisory-detection automation for trunk. It is not a required
PR check and does not replace dependency-review.

## Documentation workflow contract

Main-branch push paths are exactly the conservative docs input set recorded
in `research.md`. Tag push/create behavior remains intact.

When `skip_deploy=true`:

- install dependencies steps skip
- production/development docs builds skip
- docs identity validation against built output skips
- combined artifact composition/upload skips
- deployment remains skipped

When `skip_deploy=false`, all existing build, validation, artifact, and deploy
behavior remains intact.

## Scorecard contract

- push trigger branches contain `main` and do not contain `release/**`
- job conditions do not include `release/` branches
- schedule and branch-protection behavior remain intact

## Validator contract

New or updated validators must run in `static-build-docs` before product
verification steps:

- `validate-ci-speed-config.mjs` proves timeout, Postgres-pull, audit-gating,
  aggregate, and no-new-retry invariants
- `validate-docker-cache-config.mjs` proves cache, image, compose, dockerignore,
  and teardown invariants
- `validate-playwright-shard-config.mjs` proves curated assignment coverage
  and workflow invocation invariants
- `validate-quick-wins-config.mjs` proves Dependabot, daily audit, docs, and
  Scorecard invariants

Validators are local structural oracles. They do not execute workflow logic on
GitHub and must not claim live cache/schedule behavior beyond static evidence.
