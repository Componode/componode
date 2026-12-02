# Quickstart Validation: CI Speed Check Fan-Out

**Feature**: `086-ci-speed-fanout`
**Date**: 2026-12-03

This is the validation/run guide for the repository-automation slice. It does
not require a product-stack seed or browser journey because the feature changes
no application or browser-visible product surface.

## Prerequisites

- Repository checkout on branch `086-ci-speed-fanout`
- Node version from `.nvmrc`
- pnpm 9.15.2 or compatible pnpm 9
- Dependencies installed with `pnpm install --frozen-lockfile`
- Docker is **not** required for the fast static validation because shard
  inventory uses `vitest list` rather than executing testcontainers

## 1. Establish the test-first oracle

Before changing `.github/workflows/ci.yml`, create
`scripts/ci/validate-ci-speed-config.mjs` and run:

```bash
node scripts/ci/validate-ci-speed-config.mjs
```

Expected pre-implementation result: the script fails because the current
monolithic `check` job does not satisfy the fan-out, aggregate, dynamic-matrix,
timing, or concurrency requirements. Capture the failure output in the task
notes or PR description. This is the infrastructure analogue of a failing
regression test.

## 2. Validate static workflow topology

After implementing the workflow and helper scripts, run:

```bash
node scripts/ci/validate-ci-speed-config.mjs
```

Expected result:

- `ci.yml` parses successfully
- job id `check` exists exactly once and is the aggregate job
- `check` needs `ci-config`, `static-build-docs`, `unit-tests`, and
  `backend-integration`
- aggregate evaluation treats every non-`success` dependency result as a
  failure
- backend integration uses a dynamic matrix generated from
  `.github/ci/backend-integration-shards.json`
- the matrix test command passes `--shard=<index>/<count>`
- no selective-test flags are present in the shard command
- concurrency cancellation is conditional on `pull_request` only
- timing write/upload steps exist for fan-out jobs and `check`

## 3. Validate exact-once shard inventory without running containers

The validation script also performs this check automatically. To inspect it
manually:

```bash
cd packages/backend
for shard in 1 2 3 4 5 6; do
  pnpm exec vitest list \
    --config vitest.integration.config.ts \
    --shard="$shard/6" \
    --filesOnly | sort > "/tmp/componode-shard-$shard.txt"
done
cat /tmp/componode-shard-*.txt | sort -u | wc -l
pnpm exec vitest list \
  --config vitest.integration.config.ts \
  --filesOnly | sort -u | wc -l
```

Expected result: both counts are the current integration inventory count (114
at implementation time), and no file appears in more than one shard. The
validator also proves that the integration shards, workspace unit lane, and the
backend contract/opt-in-performance residual command together cover the
complete backend test inventory exactly once. This validates coverage
partitioning only; it is not a substitute for the CI suite executing the tests.

## 4. Smoke-test timing JSON generation

From the repository root:

```bash
mkdir -p ci-timing
node scripts/ci/write-ci-timing.mjs \
  --job local-smoke \
  --lane local-smoke \
  --outcome success \
  --started-at "$(date -u +%Y-%m-%dT%H:%M:%S.000Z)" \
  --started-at-ms "$(date +%s000)" \
  --output ci-timing/local-smoke.json
cat ci-timing/local-smoke.json
rm -rf ci-timing
```

Expected result: valid JSON with schema version `1`, run metadata (when GitHub
environment variables are absent these may be `local`), outcome, timestamps,
and non-negative duration. Do not commit the local `ci-timing/` directory.

## 5. Validate repository checks affected by the change

Because this slice changes workflow/config/documentation rather than
application source, run:

```bash
pnpm build
scripts/validate-trunk-release-config.sh
node scripts/ci/validate-ci-speed-config.mjs
```

If package scripts or package-local files change during implementation, run
the owning package verification commands required by `AGENTS.md` as well.

## 6. Validate the pull request's own CI evidence

Open the implementation PR targeting `main` and inspect its `CI` run:

- exactly one required aggregate context named `check` represents correctness
- `static-build-docs`, `unit-tests`, and six `backend-integration` lanes run
  in parallel rather than inside one monolithic `check` job
- all six backend lanes derive from the same matrix count
- `e2e`, dependency-review, and CodeQL jobs are unchanged in purpose
- each fan-out job summary contains a CI timing row
- artifacts include `ci-timing-static-build-docs`,
  `ci-timing-unit-tests`, six `ci-timing-backend-integration-shard-*`
  artifacts, and `ci-timing-aggregate-check`
- timing JSON parses and includes run id, lane, outcome, timestamps, and
  elapsed duration
- no lane fails because a wall-clock budget was exceeded

## 7. Validate cancellation semantics

Preferred non-destructive validation on the implementation PR:

1. Push an initial commit or empty amend to the PR branch.
2. While the PR run is in progress, push another small commit.
3. Confirm the older pull-request run is cancelled and the newest continues.
4. Confirm no push event on `main` or `release/**` is cancelled by this
   workflow. Static validation of the concurrency expression is sufficient for
   protected branches in this PR; do not create test pushes directly to
   protected branches.

## Failure handling

- **Validator cannot parse `ci.yml`**: fix YAML syntax before debugging logic.
- **Shard inventory mismatch**: inspect the Vitest include glob and shard
  indexes; do not compensate with curated file lists in this slice.
- **Missing timing artifact**: fix the write/upload step ordering and
  `if` conditions; never mark the run healthy by ignoring missing evidence.
- **Aggregate skipped**: the topology is wrong; `check` must use `if: always()`
  and explicit result evaluation.
- **Push run cancellation observed**: revert the concurrency change before
  merging; protected-branch evidence cancellation is outside the ratified
  design.
