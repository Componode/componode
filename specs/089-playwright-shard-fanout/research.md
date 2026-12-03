# Research: CI Speed Playwright Shard Fan-Out

**Feature**: `089-playwright-shard-fanout`
**Date**: 2026-12-03

## Research inputs

- `researches/adrs/ADR-135-ci-speed-topology-and-test-parallelization.md`
- `researches/ci-speed-engineering_research.md`
- `.github/workflows/ci.yml`
- `playwright/playwright.config.ts`
- `playwright/scripts/{env,preflight,compose,run,down}.ts`
- `playwright/tests/infra/{preflight,stack-lifecycle}.spec.ts`
- `scripts/ci/{validate-ci-speed-config,validate-docker-cache-config,validate-playwright-viewport-config,write-ci-timing,evaluate-check}.mjs`
- Playwright documentation: <https://playwright.dev/docs/test-sharding>,
  <https://playwright.dev/docs/test-cli>, and <https://playwright.dev/docs/test-projects>
- GitHub Actions composite-action documentation was checked only to reject that
  abstraction for this slice; the final design keeps lane steps visible in the
  workflow.

## Baseline evidence

On the pre-change branch, `pnpm exec playwright test --list` in `playwright/`
reports **214 tests in 51 files**:

| Project | Listed tests | Role |
|---------|-------------:|------|
| `chromium-desktop` | 192 | Full desktop browser, journey, importer, accessibility, security, API, data, and infrastructure coverage |
| `firefox-smoke` | 11 | Tagged Firefox smoke subset |
| `webkit-smoke` | 11 | Tagged WebKit smoke subset |

A project-filtered shard inventory using the current suite shows that
Playwright's built-in shard assignment already provides the desired coverage
shape:

```text
pnpm exec playwright test --list --project=chromium-desktop --shard=1/3  → 70 tests in 16 files
pnpm exec playwright test --list --project=chromium-desktop --shard=2/3  → 63 tests in 19 files
pnpm exec playwright test --list --project=chromium-desktop --shard=3/3  → 59 tests in 16 files
overlap across the three lists: 0
union across the three lists: 192
```

The corresponding smoke-project inventory command:

```text
pnpm exec playwright test --list --project=firefox-smoke --project=webkit-smoke
```

reports 22 tests in 9 files: 11 Firefox rows, 11 WebKit rows, and 0 desktop
rows. These measurements are inventory evidence only; they do not replace full
workload execution.

## Decision 1: use built-in Playwright sharding with a project filter

**Decision**: Desktop lanes run Playwright with both
`--project=chromium-desktop` and `--shard=<index>/<count>`. The initial count
is three and comes from a centralized repository config.

**Rationale**: ADR-135 explicitly chooses Playwright's built-in shard
assignment before any curated or duration-aware placement. The measured local
inventory proves that the built-in mechanism partitions the current desktop
suite into disjoint lanes whose union is complete. Because `fullyParallel` is
false, sharding is file-oriented rather than per-test balancing; that is
acceptable in this slice and makes imbalance visible for later tuning.

**Alternatives considered**:

- Curate files into manual groups — rejected because ADR-135 defers curated
  assignment until measured imbalance justifies it.
- Build a duration-aware splitter — rejected as premature and more complex
  than the reversible first implementation.
- Run all projects in every shard and rely on project grep — rejected because
  it would duplicate or entangle smoke coverage in desktop lanes.

## Decision 2: desktop shards use separate matrix legs; smoke remains a separate job

**Decision**: Add an `e2e-desktop` matrix job for desktop shards and an
`e2e-browser-smoke` job for Firefox/WebKit smoke. The aggregate job id remains
exactly `e2e` and depends on both lane jobs.

**Rationale**: ADR-135 says Firefox and WebKit smoke coverage runs in a
separate smoke job. Separate job definitions make purpose, logs, timing,
artifact names, and failure attribution clear. A matrix leg is a separate
runner/job instance for each desktop shard, while the smoke lane is visibly
not part of the desktop shard matrix.

**Alternatives considered**:

- Put desktop shards and smoke in one matrix — rejected because it obscures
  the ratified separate-smoke-job boundary and makes smoke look like a desktop
  shard variant.
- Keep one serial `e2e` execution job — rejected because it cannot reduce the
  dominant desktop serial cost.
- Parallelize tests inside one stack — rejected because the suite deliberately
  shares mutable database and mock-control-plane state within a stack.

## Decision 3: extend `ci-config` instead of adding a second config job

**Decision**: The existing `ci-config` job gains a second output,
`playwright-desktop-matrix`, produced by a new
`scripts/ci/playwright-desktop-matrix.mjs` helper. `e2e-desktop` consumes that
output; aggregate `e2e` evaluates `ci-config` and lane results fail-closed.

**Rationale**: `ci-config` already exists to centralize matrix generation for
backend integration shards. Reusing it avoids another checkout/setup job and
keeps CI matrix inputs in one place. If config generation fails, dependent
lanes are skipped and both aggregate gates remain non-successful.

**Alternatives considered**:

- Add a separate `e2e-config` job — rejected as duplicate fixed cost with no
  semantic benefit.
- Hard-code `matrix.include` entries in workflow YAML — rejected because the
  shard count must be centralized and tunable without editing independent lane
  definitions.
- Reuse the backend integration matrix — rejected because backend and browser
  shard counts tune independently.

## Decision 4: lane isolation uses guarded workload project names plus lane port offsets

**Decision**: The orchestrator accepts the base `componode-pw` project for
local/default use and workload-prefixed lane names such as
`componode-pw-desktop-1` or `componode-pw-smoke`. It continues to reject the
normal `componode` project, unscoped names, shell-unsafe names, and names
outside the `componode-pw` workload namespace. A numeric lane input offsets
the default host ports deterministically unless explicit port overrides are
provided.

**Rationale**: Each GitHub Actions matrix leg normally receives its own hosted
runner, so lanes cannot share Docker state there. Nevertheless, distinct
project names make isolation explicit in logs, labels, volumes, networks, and
any local multi-lane experimentation. Deterministic port offsets prevent
accidental host-port collisions when lanes are run on one host and preserve
the existing preflight safety model. Keeping the `componode-pw` prefix guard
preserves the important original invariant: the test orchestrator can never
target the normal `componode` stack.

**Alternatives considered**:

- Keep exactly `componode-pw` everywhere — rejected because lanes would be
  indistinguishable and local simultaneous experiments would collide.
- Allow arbitrary project names — rejected because it weakens the fail-closed
  normal-stack guard.
- Derive random ports — rejected because reproducibility and static validation
  matter more than avoiding deterministic allocation.
- Rely solely on GitHub runner isolation — rejected because the repository
  contract should also be safe in local/debug use.

## Decision 5: reuse Buildx Bake image builds inside every browser lane

**Decision**: Each desktop shard and the smoke lane performs the slice-2
Buildx Bake image build with the same ten image-specific `type=gha` cache
scopes, verifies runner-local images through `PW_PREBUILT_IMAGES=1`, and then
starts only its own Compose workload.

**Rationale**: Docker images cannot be shared directly between independent
GitHub-hosted runners. The GitHub Actions cache is the mechanism slice 2
established to make repeated lane setup cheap. Concurrent lanes read the same
scopes and may write equivalent cache entries; export errors are already
non-blocking (`ignore-error=true`), while correctness never depends on cache
success. This repeated setup cost is an accepted shard-per-stack tradeoff and
is exactly what timing evidence must measure.

**Alternatives considered**:

- Build images once and upload them as artifacts — rejected as large, slow,
  and operationally awkward compared with layer caching.
- Publish reusable images to GHCR — rejected/deferred by ADR-135 until Actions
  cache measurements prove insufficient.
- Let Compose build images inside each lane without Bake — rejected because it
  bypasses the validated slice-2 cache path.
- Designate only one lane as cache writer — rejected as unnecessary topology
  coupling; cache writes are an optimization and duplicate equivalent writes
  are preferable to making lanes depend on one another.

## Decision 6: workflow duplication is preferable to a composite-action abstraction

**Decision**: Keep the lane setup/build/run/teardown steps explicit in
`.github/workflows/ci.yml`, accepting duplication between the desktop matrix
job and smoke job.

**Rationale**: GitHub composite actions can contain `uses` steps, but the
official documentation notes that composite actions collapse logging into a
single caller step. End-to-end lanes are expensive and failure-prone enough
that granular step visibility in the Actions log is operationally valuable.
The desktop matrix already collapses three shard lanes into one definition, so
only one additional smoke-lane definition is duplicated.

**Alternatives considered**:

- Local composite action for the complete lane — rejected because it reduces
  step-level observability and complicates `failure()`/`always()` semantics.
- Reusable workflow — rejected because it adds another workflow indirection
  for only two lane definitions and complicates matrix/evidence inspection.
- YAML anchors — rejected because they are not a reliable GitHub Actions
  authoring contract and would obscure the workflow.

## Decision 7: timing expands to total lane and aggregate evidence

**Decision**: Every browser lane writes report-only timing JSON and GitHub
Step Summary rows for image build duration and total lane duration. Aggregate
`e2e` writes aggregate evaluation timing. Artifact names include the lane or
matrix index so parallel uploads cannot collide.

**Rationale**: Slice 1 established machine-readable timing as part of CI-speed
implementation. Slice 2 measured the monolithic image build. Shard-per-stack
now multiplies fixed setup cost, so lane-level evidence is needed to evaluate
whether caching and parallelism are effective. Timing remains report/review
evidence only and never becomes a correctness gate.

**Alternatives considered**:

- Keep only image-build timing — rejected because it cannot show desktop
  shard imbalance or total lane critical path.
- Add an external observability service — rejected by ADR-135 phase-1 scope.
- Fail lanes when they exceed latency budgets — rejected by ADR-135 because
  hosted-runner variance is not a correctness signal.

## Decision 8: static validators are the test-first oracle

**Decision**: Add `scripts/ci/validate-playwright-shard-config.mjs` before
workflow implementation and update the stale invariants in
`validate-ci-speed-config.mjs` and `validate-docker-cache-config.mjs`.
Focused Playwright infra tests are updated first to require guarded lane-aware
compose/preflight behavior. The new validator is invoked from
`static-build-docs`.

**Rationale**: Workflow YAML and orchestrator drift otherwise appears only in
slow CI or, worse, after merge as a false-green gate. Static validation can
prove centralized count, matrix generation, explicit project/shard arguments,
separate smoke selection, fail-closed aggregate dependencies, lane isolation
inputs, unchanged retry policy, and absence of wall-clock gates. The existing
infra tests are executable unit-like Playwright tests for the orchestrator's
safety guard and can fail before implementation.

**Alternatives considered**:

- Rely only on the PR's workflow run — rejected because structural mistakes
  would cost slow CI cycles and might be misread as product flakes.
- Use `playwright test --list` as the only static validation in CI — rejected
  because it does not validate workflow fail-closed aggregation or lane stack
  identity.
- Relax existing exact-project tests without replacement — rejected because
  the normal-stack safety guard remains essential.

## Open risks and mitigations

| Risk | Mitigation |
|------|------------|
| Cross-file shared-state assumptions surface only when files are split across stacks | Inventory-first implementation, full local/CI workload evidence, and minimal test-file self-containment fixes if a hidden dependency is exposed; no per-test namespacing redesign. |
| Built-in file-level sharding is imbalanced | Preserve timing evidence per lane; tune centralized count later before considering curated assignment. |
| Concurrent Bake cache writes race | Cache export remains non-blocking and correctness does not depend on cache success; timing evidence shows whether the duplicated cost is acceptable. |
| Matrix aggregation hides exactly which lane caused failure | Lane jobs retain separate logs/artifacts; aggregate is deliberately only the branch-protection contract, not the diagnostic interface. |
| Test/report artifact paths collide in local multi-lane experiments | CI lanes use separate runners; the primary guaranteed isolation is Compose stack state. Local parallel experimentation remains a power-user flow, while default local `pnpm e2e` stays single-stack. |
| Smoke tags drift and smoke coverage silently disappears | Existing viewport validator preserves project grep invariants; shard validator also checks the smoke lane's explicit project filters. |

## Final decision stack

1. `chromium-desktop` fans out to a centralized three-shard matrix using
   Playwright `--shard` plus `--project=chromium-desktop`.
2. Firefox/WebKit smoke runs in a separate `e2e-browser-smoke` job with
   unchanged `@smoke` semantics.
3. `ci-config` generates the desktop matrix; aggregate `e2e` fail-closed
   evaluates config, desktop matrix, and smoke outcomes.
4. Each lane runs a distinct guarded Compose project with deterministic lane
   port offsets; serial execution inside the stack remains unchanged.
5. Each lane reuses the slice-2 Buildx Bake image cache path and verifies
   runner-local prebuilt images.
6. Lane and aggregate timing remain report-only Step Summary plus JSON
   artifacts.
7. Static validators and focused orchestrator tests are written first; full
   workload and PR CI evidence are required before shipping.
