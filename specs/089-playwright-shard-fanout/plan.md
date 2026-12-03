# Implementation Plan: CI Speed Playwright Shard Fan-Out

**Branch**: `089-playwright-shard-fanout` | **Date**: 2026-12-03 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/089-playwright-shard-fanout/spec.md`

## Summary

Implement the fourth ADR-135 CI-speed slice as a small, reversible browser
topology change. The single serial `e2e` execution job is split into purpose-
specific lanes: a centralized three-shard `chromium-desktop` matrix and a
separate Firefox/WebKit smoke lane. Every lane starts its own isolated Compose
workload stack, while Playwright remains serial inside that stack. The stable
required check context named exactly `e2e` becomes a fail-closed aggregate over
those lanes, matching the aggregate-gate pattern already established for
`check`.

Playwright's built-in `--shard=index/count` assignment is used with an explicit
`--project=chromium-desktop` filter. The smoke lane explicitly selects
`firefox-smoke` and `webkit-smoke`, whose existing `@smoke` grep semantics stay
unchanged. Lane-specific Compose project names and deterministic lane port
offsets make stack isolation explicit. The slice reuses the slice-2 Buildx Bake
image cache path in every lane and extends report-only timing JSON/summaries to
image build, total lane execution, and aggregate evaluation.

The implementation intentionally excludes application behavior changes,
per-test data namespacing, broader test-isolation redesign, curated or
duration-aware shard assignment, retry/flakiness policy changes, Docker image
redesign or publication, boot/seed/enrollment optimization, hard wall-clock
correctness gates, merge automation, and any `develop`/umbrella branch.

## Technical Context

**Language/Version**: TypeScript for Playwright orchestration and tests,
dependency-free Node.js 24 `.mjs` CI validation/matrix scripts, GitHub Actions
YAML, Markdown documentation. No application TypeScript source changes are
planned.

**Primary Dependencies**: Playwright 1.64.1 built-in project selection and
sharding, existing Componode Playwright Compose workload, existing GitHub
Actions `CI` workflow, Docker Buildx Bake with the slice-2 `type=gha` cache
scopes, repository-local static validation scripts. No new package dependency
is planned.

**Storage**: N/A for application data. Each lane's PostgreSQL workload remains
an ephemeral shared fixture scoped to that lane's Compose project; no schema or
seed-contract migration is part of this slice.

**Testing**: Infrastructure-adapted test-first validation. Before changing the
workflow/orchestrator, `scripts/ci/validate-playwright-shard-config.mjs` and
updated Playwright infra tests are written and shown to fail against the
current unsharded/exact-project-name topology. After implementation, static
validators check workflow topology, centralized shard count, fail-closed
aggregation, lane isolation inputs, unchanged smoke selection, unchanged retry
policy, and no wall-clock gate. `playwright test --list` verifies effective
project/shard inventory without booting the stack. The complete `pnpm e2e`
workload remains the local behavioral oracle, and the PR's own fanned-out `e2e`
run is required evidence.

**Target Platform**: GitHub Actions `ubuntu-latest` hosted runners and the
repository's Docker Compose Playwright workload. Local Docker remains supported
through the existing single-stack default path.

**Project Type**: Repository test infrastructure / continuous-integration
browser validation topology.

**Performance Goals**: Qualitatively reduce end-to-end wall-clock latency by
parallelizing the 192-test desktop inventory across three independent stacks
and running the 22 smoke-project tests separately. Timing remains report/review
evidence only; no latency or imbalance budget becomes a correctness gate.

**Constraints**: Preserve full intentional coverage; no impact selection,
smoke substitution, skipped coverage, cached outcomes, or post-merge escape
hatch; stable required context named exactly `e2e`; initial desktop shard count
three and centralized; built-in Playwright shard assignment only; serial
execution inside each stack; smoke `@smoke` selection unchanged; no application
behavior change; one small PR directly targeting `main`.

**Scale/Scope**: `.github/workflows/ci.yml`, one central shard-count config,
one matrix generator, one or more static validator updates, Playwright
orchestrator lane-identity handling, focused Playwright infra tests,
Playwright/CI documentation, roadmap status at ship time, and spec artifacts.
No database schema, API, importer, frontend runtime, Dockerfile, release, or
dependency behavior change.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Application | Verdict |
|-----------|-------------|---------|
| I. Single-organization/self-hosted | N/A — repository automation only. | PASS |
| II. Importer-first | Importer implementation contracts are unchanged; importer e2e coverage remains required exactly once in desktop shards. | PASS |
| III. Two-level taxonomy | N/A — taxonomy unchanged. | PASS |
| IV. Environment-as-instance | N/A — catalog environment/model unchanged. | PASS |
| V. Factual vs. meaning layer | Importer-declared edge behavior remains covered; no product-edge automation or meaning-layer change. | PASS |
| VI. Test-first | Adapted for test infrastructure: static workflow/topology validators and focused orchestrator tests are written before implementation and must fail first. The changed surface is itself Playwright coverage, so the full workload and PR e2e run are behavioral tests. | PASS (explicit adaptation) |
| VII. Observability | CI timing/reporting is extended to lane and aggregate evidence; no runtime production path is added and no secrets are logged. | PASS |
| Documentation rules | Playwright guidance, coverage governance, CI topology documentation, roadmap status, and generated-doc ownership rules are updated in the same change where applicable. | PASS |
| Dependency/supply-chain rules | No new package dependency and no workflow action version change is planned. | PASS |
| ADR fidelity | The design implements ADR-135 decision 4/6 within ratified boundaries. No amendment is currently required because project filters, lane naming, and aggregation mechanics are implementation details rather than new contract surfaces. | PASS |

No violations requiring Complexity Tracking justification.

## Project Structure

### Documentation (this feature)

```text
specs/089-playwright-shard-fanout/
├── plan.md                                  # This file
├── research.md                              # Decision and verification log
├── data-model.md                            # Lane/shard/stack/gate entities and invariants
├── quickstart.md                            # Validation and PR-evidence runbook
├── contracts/
│   └── playwright-shard-gate.md             # Lane, isolation, coverage, timing, and gate contracts
└── tasks.md                                 # (/speckit-tasks output)
```

### Source Code (repository root)

```text
.github/ci/
└── playwright-desktop-shards.json           # Central desktop shard count (initially 3)

.github/workflows/
└── ci.yml                                   # Desktop matrix, separate smoke lane, aggregate e2e

scripts/ci/
├── playwright-desktop-matrix.mjs            # Central matrix generator
├── validate-ci-speed-config.mjs             # Remove stale unsharded-e2e invariant; retain check-gate validation
├── validate-docker-cache-config.mjs         # Recognize cached image builds in browser fan-out lanes
├── validate-playwright-viewport-config.mjs  # Retain viewport/retry invariants; adjust only if topology text conflicts
└── validate-playwright-shard-config.mjs     # New shard/fan-out structural validator

playwright/scripts/
├── env.ts                                   # Lane-aware compose project and deterministic port derivation
├── preflight.ts                             # Allow guarded workload lane projects; check the active project
├── compose.ts                               # Scope compose invocations to the active workload project
├── run.ts                                   # Pass lane identity through compose env and forwarded Playwright args
└── down.ts                                  # Tear down only the active workload project

playwright/tests/infra/
├── preflight.spec.ts                        # Lane project acceptance/rejection and port-safety expectations
└── stack-lifecycle.spec.ts                  # Compose guard expectations for base and lane projects

playwright/
├── README.md                                # Local/CI lane operating guidance
├── coverage-matrix.md                       # Browser topology governance
└── tests/README.md                          # Authoring guidance for sharded desktop vs smoke lanes

docs/
├── branching-and-releasing.md               # Current required e2e fan-out/gate topology
└── roadmap.md                               # Ship status / next initiative at ship time
```

**Structure Decision**: This is a repository-infrastructure feature centered in
GitHub Actions and `playwright/` orchestration, with static CI validation in
`scripts/ci/` and documentation in existing canonical locations. No package
under `packages/` is intentionally modified.

## Phase 0 Research Summary

Research is complete in [research.md](research.md). Key resolved decisions:

1. Use Playwright's built-in `--shard` with an explicit desktop project filter;
   the pre-change inventory demonstrates three disjoint shards whose union is
   exactly the 192 desktop tests.
2. Keep Firefox/WebKit in a separate smoke lane with two explicit `--project`
   filters; the pre-change inventory demonstrates 11 tests per smoke project
   and zero desktop duplication.
3. Extend the existing `ci-config` job with a Playwright desktop matrix output
   rather than adding a second configuration job.
4. Keep the aggregate context as job id `e2e` and rename execution lanes to
   distinct internal jobs; branch protection continues to consume only `e2e`.
5. Reuse the slice-2 Bake cache path in every lane because each hosted runner
   has an independent local Docker store; repeated fixed cost is accepted and
   measured.
6. Use guarded workload-prefixed Compose project names plus deterministic lane
   port offsets rather than weakening the existing normal-stack safety guard.
7. Treat static validation plus inventory checks as the test-first oracle, then
   prove behavior with the real workload and the PR's own CI run.

## Phase 1 Design Summary

Design artifacts are complete:

- [data-model.md](data-model.md) — lane, shard, stack, project-selection,
  timing, and aggregate-gate invariants.
- [contracts/playwright-shard-gate.md](contracts/playwright-shard-gate.md) —
  externally visible e2e/fan-out contract and explicit non-contracts.
- [quickstart.md](quickstart.md) — failing-oracle, static, inventory, local
  workload, and PR-evidence validation guide.

## Constitution Check — Post-Design Re-evaluation

The design remains within all seven principles. It implements ratified ADR-135
topology without adding a new contract surface, so no ADR amendment is required.
No new dependency, API, schema, runtime surface, security exception, retry-policy
change, or coverage reduction is introduced.
