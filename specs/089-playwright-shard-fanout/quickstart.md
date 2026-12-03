# Quickstart Validation: CI Speed Playwright Shard Fan-Out

**Feature**: `089-playwright-shard-fanout`
**Date**: 2026-12-03

This is the validation/run guide for the repository-automation slice. It uses
static validation, Playwright inventory commands, focused orchestrator tests,
and the real Compose workload. There is no separate product-stack manual flow
because application behavior is intentionally unchanged.

## Prerequisites

- Repository checkout on branch `089-playwright-shard-fanout`
- Node version from `.nvmrc`
- pnpm 9.15.2 or compatible pnpm 9
- Root dependencies installed with `pnpm install --frozen-lockfile`
- Playwright workload dependencies installed with
  `(cd playwright && pnpm install --frozen-lockfile)`
- Docker available for full workload validation

## 1. Establish the test-first oracle

Before changing `.github/workflows/ci.yml` or the Playwright orchestrator,
create/update the structural and focused tests:

```bash
node scripts/ci/validate-playwright-shard-config.mjs
(cd playwright && pnpm exec playwright test tests/infra/preflight.spec.ts tests/infra/stack-lifecycle.spec.ts --project=chromium-desktop)
```

Expected pre-implementation result: the new structural validator fails because
the workflow still uses the monolithic execution job, no centralized desktop
matrix exists, and lane isolation inputs are absent. The focused infra tests
fail because preflight/compose guards still reject lane-prefixed workload
projects or lack lane-port expectations. Capture this failure in implementation
notes or the PR description.

## 2. Validate static topology after implementation

From the repository root:

```bash
node scripts/ci/validate-playwright-shard-config.mjs
node scripts/ci/validate-ci-speed-config.mjs
node scripts/ci/validate-docker-cache-config.mjs
node scripts/ci/validate-playwright-viewport-config.mjs
```

Expected result:

- `.github/ci/playwright-desktop-shards.json` exists and initially uses count 3
- `ci-config` emits the generated Playwright desktop matrix
- `e2e-desktop` is a matrix with `fail-fast: false` using
  `--project=chromium-desktop` and built-in `--shard=<index>/<count>`
- `e2e-browser-smoke` is separate and selects exactly the two smoke projects
- aggregate job id `e2e` runs `if: always()`, executes no browser tests, and
  fail-closed evaluates `ci-config`, desktop, and smoke results
- lane compose-project and lane-index isolation inputs are present
- Buildx Bake cache behavior from slice 2 remains intact in browser lanes
- responsive project consolidation, serial execution, and retry count remain
  intact
- no selective-test or wall-clock gate mechanism is present

## 3. Validate matrix generation

```bash
node scripts/ci/playwright-desktop-matrix.mjs
```

Expected result: parseable JSON shaped like:

```json
{"include":[{"index":1,"count":3},{"index":2,"count":3},{"index":3,"count":3}]}
```

The exact whitespace is irrelevant. Every entry must share the same count and
use one-based indexes.

## 4. Validate focused orchestrator safety tests

```bash
cd playwright
pnpm exec playwright test tests/infra/preflight.spec.ts tests/infra/stack-lifecycle.spec.ts --project=chromium-desktop
```

Expected result:

- base `componode-pw` remains accepted for the default local workload
- safe lane names such as `componode-pw-desktop-1` and `componode-pw-smoke`
  are accepted
- the normal `componode` project, empty names, shell-unsafe names, and names
  outside the workload prefix are rejected
- compose invocation guards preserve the active lane project
- lane port derivation preserves distinct valid ports and does not collide
  with the normal stack defaults

These tests exercise orchestrator logic without booting the full stack.

## 5. Validate effective project/shard inventory without booting the stack

```bash
cd playwright
for i in 1 2 3; do
  pnpm exec playwright test --list --project=chromium-desktop --shard="$i/3"
done
pnpm exec playwright test --list --project=firefox-smoke --project=webkit-smoke
```

Expected result:

- each desktop shard list contains only `[chromium-desktop]` rows
- the three desktop shard lists have no duplicate rows and their union equals
  the unsharded desktop inventory
- the smoke inventory contains only `[firefox-smoke]` and `[webkit-smoke]`
  rows
- smoke rows remain the existing `@smoke` subset

On the pre-change baseline this means 192 desktop tests total and 11 tests per
smoke project; exact totals may evolve with unrelated tests.

## 6. Run the default local complete workload

Before shipping, verify that the default local single-stack path remains intact:

```bash
cd playwright
pnpm e2e
```

Expected result: the complete unsharded local suite passes against
`componode-pw` and tears down normally. If a failure occurs, use
`pnpm e2e:debug` for diagnosis and `pnpm e2e:down` afterward.

This local run does not prove CI lane isolation by itself; it proves the
orchestrator did not regress the supported default workflow.

## 7. Optionally validate lane orchestration locally

To smoke-test lane inputs without running parallel local lanes, run one lane at
a time with explicit environment variables, for example:

```bash
cd playwright
PW_COMPOSE_PROJECT=componode-pw-desktop-1 PW_LANE_INDEX=1 \
  pnpm e2e -- --project=chromium-desktop --shard=1/3 --grep "stack smoke"
PW_COMPOSE_PROJECT=componode-pw-desktop-1 PW_LANE_INDEX=1 pnpm e2e:down
```

Expected result: preflight accepts the lane project, allocated ports are free,
and teardown removes only that lane project. This is an optional debug aid;
parallel local lanes are not the required validation path because artifact and
private-material directories are shared on one checkout.

## 8. Validate repository checks affected by the change

Because this slice changes workflow validation/config/documentation rather
than application source, run:

```bash
pnpm build
node scripts/ci/validate-playwright-shard-config.mjs
node scripts/ci/validate-ci-speed-config.mjs
node scripts/ci/validate-docker-cache-config.mjs
node scripts/ci/validate-playwright-viewport-config.mjs
pnpm --filter @componode/backend docs:api:check
pnpm --filter @componode/backend docs:importers:check
pnpm --filter @componode/backend docs:schema:check
pnpm --filter @componode/backend docs:sidebar:check
pnpm --filter @componode/backend docs:oracle:check
```

If implementation touches package source or package-local files unexpectedly,
run the owning package verification commands required by `AGENTS.md` as well.

## 9. Validate the pull request's own CI evidence

Open the implementation PR targeting `main` and inspect its `CI` run:

- exactly one end-to-end required context named `e2e` represents the complete
  browser validation result
- three initial desktop matrix legs appear plus a separate browser-smoke lane
- each lane logs a distinct `componode-pw-*` Compose project identity
- desktop logs contain only `[chromium-desktop]` rows and the expected shard
  inventory
- smoke logs contain only `[firefox-smoke]` and `[webkit-smoke]` rows
- aggregate `e2e` waits for and evaluates all required lanes
- timing artifacts exist for lane image build, total lane execution, and
  aggregate evaluation
- no validation fails solely because a wall-clock budget was exceeded

## Failure handling

- **A shard is missing tests**: compare `--list` output for all shards against
  the unsharded desktop inventory before changing test files.
- **A hidden cross-file dependency appears**: diagnose which fixture or seed
  assumption was implicit; make the smallest file-local setup correction. Do
  not introduce per-test namespacing or broad isolation redesign in this slice.
- **Compose project is rejected**: use the `componode-pw` prefix and lowercase
  lane suffix; never point orchestration at the normal `componode` stack.
- **Ports are busy locally**: set explicit `PW_*_PORT` overrides or stop the
  conflicting local workload; do not weaken normal-stack collision checks.
- **Smoke inventory disappears**: restore project-level `@smoke` selection and
  the smoke lane's two explicit project filters before merging.
- **Aggregate `e2e` is green while a lane failed/skipped**: fix the aggregate
  dependency evaluation; never merge a topology that can false-green missing
  coverage.
- **Bake cache is cold or slow**: treat it as timing evidence. Do not add GHCR
  publication or hard latency failure logic in this slice.
