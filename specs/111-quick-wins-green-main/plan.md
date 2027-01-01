# Implementation Plan: Quick Wins and a Green Main

**Branch**: `111-quick-wins-green-main` | **Date**: 2027-01-01 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/111-quick-wins-green-main/spec.md`

## Summary

Implement the second CI/release initiative from ADR-140/ADR-141: remove the
small, independently safe sources of CI waste while making recurring `main`
failures explicit and fixing their still-reproducing causes. The feature keeps
the required validation contract intact: no test retries are added, required
check names and rulesets do not change, and template databases, change-aware
test skipping, merge queues, preflight gating, and cross-workflow image
promotion remain later-initiative work.

The implementation has five coordinated slices:

1. **Trunk reliability evidence**: re-check every failure category recorded in
   `researches/ci-path-aware-and-speed_research.md`; document fixed,
   fixed-here, or non-reproducing/monitoring dispositions in
   `failure-dispositions.md`. Backend integration lanes explicitly pull the
   Postgres test image before testcontainers start, and all CI validation/e2e
   jobs receive explicit 15-minute timeout guardrails.
2. **Docker cache and mock-image deduplication**: pull-request e2e jobs read
   the shared Buildx/GitHub Actions cache but never write it. Only the first
   desktop shard on authoritative `main` pushes writes cache entries. The
   eight identical mock services consume one shared `componode-pw/mocks:local`
   image, reducing the build/cache identities to application, agent, mocks,
   and runner. Root `.dockerignore` excludes non-application documentation,
   workflow, e2e-harness, changeset, and agent-instruction paths.
3. **e2e lane efficiency**: disposable workload teardown uses a zero stop
   timeout, and desktop Playwright shards move from contiguous built-in
   assignment to a deterministic file-level assignment that distributes heavy
   importer/infrastructure/journey files across lanes without dropping any
   spec file.
4. **Dependency automation noise reduction**: Dependabot groups eligible
   GitHub Actions and production minor/patch updates, keeps majors separate,
   and disables automatic rebasing. `pnpm audit` remains mandatory for pushes
   and dependency-changing pull requests, ordinary non-dependency PRs skip it,
   and a separate daily trunk audit workflow detects newly published
   advisories without false-failing unrelated PRs.
5. **Non-validation workflow waste removal**: documentation publication uses
   path-appropriate trunk triggers and skips discarded install/build work
   after a pre-release skip decision; Scorecard no longer runs merely because
   an exceptional `release/**` branch was pushed.

All workflow behavior is specified through testable local contracts. Pure
logic receives `node:test` coverage before implementation; workflow topology
receives failing structural validators before workflow edits. The PR records
before/after evidence where observable and labels real cache/timing effects
that cannot be measured before merge as unmeasured.

## Technical Context

**Language/Version**: YAML (GitHub Actions and Dependabot), dependency-free
Node.js 24 `.mjs` helpers and Node built-in `node:test` tests, Bash workflow
steps, TypeScript orchestration in `playwright/scripts/`, JSON configuration,
and Markdown documentation.

**Primary Dependencies**: Existing GitHub Actions hosted runners; existing
SHA-pinned `actions/checkout`, `pnpm/action-setup`, `actions/setup-node`,
`docker/setup-buildx-action`, `docker/bake-action`, and
`actions/upload-artifact`; Docker Buildx Bake and the GitHub Actions cache
backend; Docker Compose; Playwright Test; Vitest/testcontainers; Dependabot
configuration. No new package dependency is planned.

**Storage**: N/A for application data. Checked-in CI helpers and validators
live in `scripts/ci/`; shard assignment derives from files under
`playwright/tests/`; short-lived timing artifacts remain workflow artifacts.
Failure dispositions live in the feature directory because they are evidence
for later CI work rather than end-user documentation.

**Testing**: Infrastructure-adapted test-first validation. Before
implementation, `node:test` tests cover dependency-change detection and
desktop shard assignment; structural validators cover Docker cache/image
topology, CI timeouts/Postgres/audit wiring, Dependabot behavior, docs and
Scorecard topology, teardown, dockerignore coverage, and retry invariants.
Those tests/validators are shown to fail against the current repository. No
browser-visible product surface changes, so new product Playwright coverage is
not applicable; the existing e2e topology itself is the changed surface and is
validated structurally plus by normal CI execution.

**Target Platform**: GitHub Actions `ubuntu-latest` hosted runners; Docker
Compose/Buildx on Linux; Node.js 24 local automation; Windows-compatible local
validation for repository scripts where practical.

**Project Type**: Repository infrastructure / CI automation / test harness
topology. No application API, database schema, importer, or frontend product
surface is expected to change.

**Performance Goals**: Reduce avoidable e2e image-build cache churn, duplicate
mock construction, discarded documentation builds, Dependabot revalidation
rounds, and e2e teardown/shard critical-path time. Timing is report-only; no
hard wall-clock budget becomes a correctness gate.

**Constraints**: Required check names (`check`, `e2e`, dependency-review, and
CodeQL contexts), repository rulesets, human merge authority, production
approval behavior, release publication ordering, and existing test retry
counts remain unchanged. Actions remain SHA-pinned and permissions remain
least-privilege. No test outcome caching, selective test skipping, template
database, merge queue, preflight gate, or cross-workflow image sharing is
introduced.

**Scale/Scope**: `.github/workflows/ci.yml`, a new small daily audit workflow,
`docs.yml`, `scorecard.yml`, `.github/dependabot.yml`, root `.dockerignore`,
`playwright/compose.test.yml`, `playwright/scripts/compose.ts`, CI helper
scripts/tests/validators, and feature-local evidence documentation.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Application | Verdict |
|-----------|-------------|---------|
| I. Single-organization/self-hosted | N/A — repository automation only; no tenant or SaaS surface. | PASS |
| II. Importer-first | N/A — importer contract and importer packages unchanged. | PASS |
| III. Two-level taxonomy | N/A — taxonomy unchanged. | PASS |
| IV. Environment-as-instance | N/A — catalog environment/model unchanged. | PASS |
| V. Factual vs. meaning layer | N/A — catalog graph and importer data contracts unchanged. | PASS |
| VI. Test-first | Adapted for infrastructure: pure workflow logic receives Node tests before implementation; workflow topology receives failing structural oracles before workflow edits. The changed surface is CI/e2e infrastructure rather than a product browser surface, so no new product journey spec is applicable. Existing full e2e coverage remains mandatory. | PASS (explicit adaptation) |
| VII. Observability | CI logs and validators report non-secret topology, lane, cache, and timing facts. Failure dispositions make trunk reliability observable without logging credentials. | PASS |
| Documentation rules | CI/release operator documentation and feature evidence update in the same change. No generated docs region is hand-edited; no product docs generated surface is expected to change. | PASS |
| Dependency/supply-chain rules | No new package dependency. Dependabot noise reduction does not weaken audit or dependency-review gates; daily audit preserves advisory visibility. | PASS |
| ADR fidelity | Implements ADR-140 decision 6 and the quick-win scope implied by ADR-141/ADR-135 measurement. Curated shard assignment is justified because ADR-135 required measurement before replacing built-in assignment and the research now contains that measurement. | PASS |

No violations requiring justification.

## Project Structure

### Documentation (this feature)

```text
specs/111-quick-wins-green-main/
├── plan.md                              # This file
├── research.md                          # Decision log and implementation facts
├── data-model.md                        # Automation entities and invariants
├── quickstart.md                        # Validation/evidence runbook
├── failure-dispositions.md              # Re-check outcomes for recurring main failures
├── evidence.md                          # Timing/cache measurement and unmeasured-boundary evidence
├── contracts/
│   └── ci-automation.md                 # Workflow/script/topology contracts
└── tasks.md                             # (/speckit-tasks output)
```

### Source Code (repository root)

```text
.github/
├── workflows/
│   ├── ci.yml                           # Timeouts, cache writer policy, audit gating, Postgres pull
│   ├── dependency-audit.yml             # New daily trunk audit workflow
│   ├── docs.yml                         # Path trigger + skip-discarded-build behavior
│   └── scorecard.yml                    # Drop release/** trigger/condition
├── dependabot.yml                       # Groups + disabled automatic rebasing
└── ci/
    └── playwright-desktop-shards.json   # Existing shard count remains centralized

scripts/ci/
├── detect-dependency-metadata-changes.mjs
├── playwright-desktop-shard-files.mjs
├── validate-quick-wins-config.mjs       # Dependabot/docs/scorecard/audit oracle
├── validate-ci-speed-config.mjs         # Updated timeout/Postgres/audit/retry oracle
├── validate-docker-cache-config.mjs     # Updated cache/image/dockerignore oracle
├── validate-playwright-shard-config.mjs # Updated curated-assignment oracle
└── tests/
    ├── dependency-metadata-changes.test.mjs
    └── playwright-desktop-shard-files.test.mjs

playwright/
├── compose.test.yml                     # Shared mocks image identity
└── scripts/compose.ts                   # Zero-timeout disposable teardown

.dockerignore                            # Non-application context exclusions
docs/
├── release.md                           # Only if CI/release operator notes need cross-linking
└── branching-and-releasing.md           # Concise CI automation topology note if needed
```

## Phase 0 Research Outcome

Research is complete in [research.md](research.md). Key resolved decisions:

1. Docker Buildx treats an empty `cache-to` override as absent, so workflow
   expressions can emit a cache-write value only for the designated writer
   without a separate generated Bake file.
2. `e2e-desktop` matrix index 1 on `main` push events is the single cache
   writer; PR lanes, release-branch lanes, other desktop shards, and browser
   smoke are read-only.
3. The mock-image build target remains the existing `mock-github` Compose
   service as the canonical build carrier, but its image becomes
   `componode-pw/mocks:local`; the other seven mock services consume that
   image and no longer declare independent build sections.
4. Desktop shard rebalancing uses deterministic file-level greedy assignment
   weighted by current spec-file line count as an objective proxy, rather
   than volatile hand-maintained test duration data. Every `.spec.ts` file is
   assigned exactly once; coverage is proven by disjoint-union tests.
5. Dependency audit relevance is intentionally narrow and fail-closed: any
   package manifest, lockfile, pnpm workspace/config metadata, or
   unresolvable diff means audit is required; pushes always audit.
6. `pnpm audit --prod --audit-level=high` works from checkout/lockfile without
   installing node_modules, so the daily audit workflow does not pay the full
   dependency-install cost.
7. Docs path filtering covers inputs that can affect published output. Tag
   triggers remain unfiltered by design, and the pre-release skip decision
   gates install/build/upload work as well as deployment.
8. Two researched failure categories are already fixed on current `main`
   (dynamic session expiry in #398 and the settings-cache race in #391); the
   feature records that evidence rather than inventing duplicate fixes.

## Phase 1 Design

### CI audit and timeout design

`ci-config` gains a `dependency-audit-required` output. For pull requests it
checks out sufficient history and runs
`scripts/ci/detect-dependency-metadata-changes.mjs` over the PR diff. Push
events always emit `true`. Failure to establish the diff also emits `true`
rather than skipping audit.

`static-build-docs` depends on `ci-config` and executes the existing
`pnpm audit --prod --audit-level=high` step only when the output is true.
This does not skip lint, typecheck, build, docs checks, or tests. It prevents
only the time-based false failure mode in which a newly published unrelated
advisory breaks an ordinary PR.

Every job in `ci.yml` receives `timeout-minutes: 15`; existing e2e limits move
from 45 to 15. This is a hang guard based on the research's 613-second slowest
successful job, not a latency target.

Backend integration lanes add an explicit `docker pull postgres:16.11-alpine`
step before Vitest starts. The CI-speed validator cross-checks that the pulled
tag matches the image constructed in `test/helpers/testcontainers.ts` so the
two references cannot silently drift.

### Docker cache and image design

Both e2e image-build lanes retain `cache-from` entries for the four reusable
identities:

```text
componode-pw-app
componode-pw-agent
componode-pw-mocks
componode-pw-runner
```

Only `e2e-desktop` matrix index 1 emits `cache-to` values, and only when
`github.event_name == 'push'` and `github.ref == 'refs/heads/main'`. The
empty-string Bake behavior verified in research means PR/non-writer lanes can
use the same workflow shape while producing no cache-write output.
`e2e-browser-smoke` has no `cache-to` lines.

`playwright/compose.test.yml` changes all eight mock services to
`image: componode-pw/mocks:local`. `mock-github` remains the canonical build
carrier because it is an existing service with the common mock build context;
its cache scope is the service-independent `componode-pw-mocks`. The other
mock services keep their distinct commands, environment, network aliases,
healthchecks, volumes, and user settings, but remove duplicate `build`
sections. The Compose prebuilt-image contract still inspects every
`componode-pw/` image reported by `docker compose config --images`; duplicate
references to the shared mocks image verify the same local image and do not
weaken the contract.

Root `.dockerignore` adds root-only non-application inputs:

```text
docs/
docs-site/
playwright/
.github/
.changeset/
.claude/
.agents/
```

These are documentation/harness/automation/instruction inputs, not runtime
application inputs. Existing exclusions for `node_modules`, `dist`, `.turbo`,
coverage, `.git`, env files, logs, `.specify`, `.devin`, `researches`, and
`specs` remain intact.

`composeDown` uses `docker compose down -v --remove-orphans --timeout 0` for
the disposable workload. Debug mode still retains the stack intentionally;
explicit cleanup is fast because workload state is disposable.

### Desktop shard assignment design

`scripts/ci/playwright-desktop-shard-files.mjs` scans
`playwright/tests/**/*.spec.ts`, normalizes paths to POSIX form, sorts them,
and assigns each file to exactly one shard. The initial implementation uses a
greedy least-loaded bin assignment weighted by line count. This is not a claim
that line count equals duration; it is a stable objective proxy that breaks
the current contiguous importer/infra/journey clustering and automatically
incorporates new spec files without a hand-maintained allocation list.

The e2e lane resolves the file list for its matrix index and passes those
files as positional Playwright filters instead of using `--shard`. Coverage
validation proves:

- assignment count equals the configured matrix count
- every spec file appears exactly once across all shards
- no file appears in two shards
- the workflow no longer passes Playwright's contiguous built-in `--shard`
- the aggregate `e2e` contract and `chromium-desktop` project are unchanged

The PR compares the resulting lane timings when CI evidence is available. If
the line-count proxy remains visibly imbalanced, the validator/test structure
permits replacing weights with measured durations in a later small change
without redesigning the mechanism.

### Dependabot and daily audit design

`.github/dependabot.yml` keeps the existing npm/docker update jobs and adds:

- `rebase-strategy: disabled` on every update entry
- a `github-actions` group for minor/patch action updates, covering coupled
  CodeQL/action updates together while major updates remain individual
- production npm minor/patch updates in one production group; major updates
  remain outside the group and therefore individual
- the existing development minor/patch grouping remains intact

Security updates are not weakened or disabled. Grouping affects version-update
PR shape; `dependency-review` and `pnpm audit` behavior remain controlled by
CI.

A new `.github/workflows/dependency-audit.yml` runs daily on the default
branch plus `workflow_dispatch`. It uses least-privilege read permissions,
checks out the repository, sets up pnpm/Node, and runs
`pnpm audit --prod --audit-level=high` without installing dependencies. A
newly published high-severity advisory therefore fails a trunk-scoped
scheduled workflow rather than an unrelated PR.

### Docs and Scorecard design

`docs.yml` adds path filtering to the `push` trigger for inputs that affect
publication output or build behavior:

```text
docs/**
docs-site/**
CONTEXT.md
package.json
pnpm-lock.yaml
.nvmrc
scripts/ci/patch-legacy-docs-build-identity.mjs
scripts/ci/validate-docs-build-identity.mjs
.github/workflows/docs.yml
```

Tag pushes remain unfiltered in practice and the `create` tag path is
preserved. The workflow still resolves the production tag and detects
pre-release trunk deployments. When `skip_deploy=true`, installation, docs
builds, identity validation, artifact composition, artifact upload, and the
deploy job are all skipped because their output cannot be used. The detection
and audit steps still run so the skip decision remains visible.

`scorecard.yml` removes `release/**` from the push trigger and removes the
release-branch job condition. Scheduled and default-branch analysis remain
unchanged.

### Failure disposition design

`failure-dispositions.md` is a feature artifact with one row per researched
failure category:

| Category | Expected disposition |
|---|---|
| fixed-expiry sessions sort | already fixed in #398; verify dynamic expiry evidence |
| concurrent settings toggle race | already fixed in #391; verify generation-guarded cache and amplified regression evidence |
| missing `postgres:16.11-alpine` | fixed here by explicit pre-test image pull and validator cross-check |
| TLS certificate import intermittent | re-run targeted backend integration coverage; if non-reproducing, record monitored intermittent with evidence and no speculative product change |
| Playwright list-standards intermittent | re-run/inspect targeted e2e evidence; if non-reproducing, record monitored intermittent and continue tracking through normal CI timing/failure evidence |
| Playwright component-group-detail intermittent | same monitored-intermittent treatment |

A non-reproduction disposition is valid only when it names the command/evidence
inspected. It must not close the category as permanently impossible; it means
"monitor, no speculative fix justified."

## Constitution Check — post-design re-evaluation

The Phase 1 design still passes every gate. The test-first adaptation is
explicit and narrower than product-code TDD because the changed surface is
workflow topology. The coverage contract remains invariant: every existing
test file still runs in exactly one desktop lane, backend integration remains
full, and audit skipping is limited to unrelated ordinary PRs while pushes and
dependency changes still audit. No validation result is hidden by retry,
cache, or job condition.

## Implementation risks and mitigations

| Risk | Mitigation |
|---|---|
| Empty-string Bake `cache-to` behavior differs in a future action/buildx version | Structural validator checks the emitted workflow contract; PR CI proves read-only operation, and cache-write behavior is treated as `main`-only post-merge evidence |
| Shared mocks image hides a future service-specific build need | Validator permits one shared identity only while all mock build definitions remain identical; any real divergence requires an explicit new image/build contract rather than a hidden build section |
| File-level shard assignment remains duration-imbalanced | Record post-change lane timing; keep assignment deterministic and adjustable without changing required gates or coverage |
| Audit diff detection accidentally skips a dependency-relevant PR | Fail-closed classifier treats unknowns as relevant; validator/tests cover manifests, lockfile, workspace metadata, renames/deletions, and diff failures |
| Docs path filter omits a real input | Use a conservative input list including package/lockfile and docs-build scripts; validator asserts the exact contract |
| Non-reproducing intermittent failures are overclaimed as fixed | Dispositions use explicit "monitor" language, link evidence, and prohibit speculative fixes |
