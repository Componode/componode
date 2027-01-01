# Quickstart: Quick Wins and Green Main Validation

**Spec**: [spec.md](spec.md)
**Contracts**: [contracts/ci-automation.md](contracts/ci-automation.md)

This guide is the local validation runbook for the implementation. The feature
changes repository automation rather than product runtime behavior, so proof
combines deterministic local tests, structural workflow validation,
Compose/Bake resolution checks, targeted reliability re-checks, and evidence
from the PR's normal CI run.

## Prerequisites

```bash
pnpm install --frozen-lockfile
```

Docker is required for Compose/Bake resolution checks and optional targeted
e2e re-checks. GitHub Actions cache-write behavior itself cannot be proven
locally; treat it as CI/post-merge evidence.

## 1. Run CI helper unit tests

```bash
pnpm test:ci-scripts
```

Expected coverage includes:

- dependency metadata detection for package manifests, lockfile, pnpm config,
  renames/deletions, non-dependency paths, and failed/unknown diffs
- desktop shard assignment disjoint-union coverage, deterministic output,
  invalid index/count failures, and non-empty shards
- existing release automation regression tests remain green

## 2. Run structural workflow validators

```bash
node scripts/ci/validate-ci-speed-config.mjs
node scripts/ci/validate-docker-cache-config.mjs
node scripts/ci/validate-playwright-shard-config.mjs
node scripts/ci/validate-quick-wins-config.mjs
node scripts/ci/validate-release-safety-config.mjs
```

Expected outcome: all pass. Together they prove:

- every CI job has a timeout no looser than 15 minutes
- backend integration pulls the exact Postgres image used by testcontainers
- audit runs for pushes/dependency-relevant PRs and is skipped only for known
  ordinary PR diffs
- no retry count increased
- only desktop shard 1 on `main` push can write Docker cache entries
- all e2e lanes can read the four reusable cache identities
- all mock services share `componode-pw/mocks:local`
- dockerignore excludes the ratified non-application paths
- teardown uses zero stop timeout
- every desktop spec file is assigned exactly once and built-in `--shard` is
  no longer used for desktop lanes
- Dependabot groups/rebase settings match contract
- daily audit exists and does not install dependencies
- docs path filtering and skip-deploy behavior match contract
- Scorecard has no `release/**` push trigger
- release-safety topology remains intact

## 3. Resolve Compose and Bake shape locally

From the repository root, with the same placeholder environment variables used
in CI, inspect Bake output:

```bash
cd playwright
docker buildx bake -f compose.test.yml --print
```

Expected outcome:

- build targets are only `app`, `agent`, `mock-github`, and `runner`
- `mock-github` resolves to `componode-pw/mocks:local`
- no independent `mock-alibaba`, `mock-control`, `mock-docker-engine`,
  `mock-kubernetes`, `mock-openshift`, `mock-url-check-target`, or
  `mock-url-importers` target remains

Also inspect Compose images:

```bash
docker compose -f compose.test.yml config --images
```

Expected outcome: all eight mock services report the shared mocks image while
external postgres/caddy/dex images remain external.

## 4. Re-check targeted trunk-failure categories

Use the exact commands recorded in `failure-dispositions.md`. At minimum:

```bash
pnpm --filter @componode/backend exec vitest run --config vitest.integration.config.ts test/integration/sessions.test.ts
pnpm --filter @componode/backend exec vitest run --config vitest.integration.config.ts test/integration/openshift-mandatory-target.test.ts
pnpm --filter @componode/backend exec vitest run --config vitest.integration.config.ts test/integration/tls-certificate-import.test.ts
```

Expected outcome:

- sessions and settings tests pass through already-fixed cause-level changes
- TLS certificate import either passes as non-reproducing evidence or produces
  a real reproduced failure that must be fixed at the cause before completion

For Playwright intermittent categories, run targeted lanes only when practical:

```bash
cd playwright
pnpm e2e:debug -- --project=chromium-desktop tests/journeys/list-standards.spec.ts
pnpm e2e:down
pnpm e2e:debug -- --project=chromium-desktop tests/journeys/component-groups.spec.ts
pnpm e2e:down
```

Record pass/fail evidence honestly. A pass is a non-reproduction disposition,
not proof the intermittent can never recur.

## 5. Verify no product regression in normal checks

Run the intelligent verification required by `AGENTS.md`. This feature should
normally have no `packages/**` source changes, so the minimal path is:

```bash
pnpm build
pnpm --filter @componode/backend docs:api:check
pnpm --filter @componode/backend docs:importers:check
pnpm --filter @componode/backend docs:schema:check
pnpm --filter @componode/backend docs:sidebar:check
pnpm --filter @componode/backend docs:oracle:check
```

If implementation does touch package source, run lint/typecheck/test/build for
each changed package as required.

## 6. Inspect PR CI evidence

On the feature PR, record the following in `evidence.md` and summarize them in
the PR body:

- image-build timing artifacts for desktop shards and browser smoke
- lane timing for the three desktop shards
- whether the PR image builds emitted no cache writes (workflow shape plus
  run behavior where visible)
- whether teardown time visibly dropped
- whether shard imbalance improved
- whether docs workflow correctly did not run for this automation-only push,
  or did run only if docs-affecting paths changed

Do not claim cache-hit stability or `main` pass-rate improvement from one PR
run. Those need post-merge samples.

## 7. Post-merge monitoring evidence

After merge, observe the first few `main` CI runs and record in the PR or
linked follow-up evidence:

- desktop shard 1 writes cache entries on `main`
- PR lanes continue to read but not write shared cache entries
- daily `Dependency Audit` appears on schedule
- any recurring failure category reappears, with a link back to
  `failure-dispositions.md`

## 8. Evidence required in the PR body

The PR body must state:

- the initial failing validator/test evidence before implementation
- before/after local or CI timing observations where available
- 100% of unavailable measurements explicitly labeled unmeasured
- whether image builds remain a dominant cost after shared mocks/cache changes
- whether cross-job image sharing is still needed as a later decision
- the disposition of every recurring `main` failure category
