# Implementation Plan: CI Speed Check Fan-Out

**Branch**: `086-ci-speed-fanout` | **Date**: 2026-12-03 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/086-ci-speed-fanout/spec.md`

## Summary

Implement the first ADR-135 CI-speed slice as a small, reversible workflow
change. The monolithic `check` job becomes a fan-out topology: static/build/
docs validation, monorepo unit tests, and a six-lane backend integration matrix
run in parallel, while a fail-closed aggregate job named exactly `check`
preserves the branch-protection and release-gate contract. The shard count is
centralized in a checked-in JSON file and expanded into a dynamic matrix.
Every fan-out lane and the aggregate write human-readable GitHub Step Summary
timing plus machine-readable JSON artifacts. Workflow concurrency cancels only
superseded pull-request runs and never cancels push evidence on `main` or
`release/**`.

The implementation intentionally excludes Docker/Dockerfile changes,
Playwright/e2e topology changes, selective testing, test-result caching, hard
wall-clock gates, merge automation, and any umbrella/`develop` branch.

## Technical Context

**Language/Version**: YAML (GitHub Actions), dependency-free Node.js 24
`.mjs` helper scripts, JSON configuration, Bash shell steps, Markdown docs.
No application TypeScript source changes are planned.

**Primary Dependencies**: GitHub Actions hosted runners, existing SHA-pinned
`actions/checkout`, `pnpm/action-setup`, `actions/setup-node`, and
`actions/upload-artifact`; pnpm workspaces + Turborepo; Vitest 5.1.2 built-in
`--shard=<index>/<count>`; GitHub Step Summary and Actions artifacts. The
validator uses the repository's existing `yaml` dependency through the backend
workspace rather than adding a package dependency.

**Storage**: N/A for application data. Checked-in shard configuration lives in
`.github/ci/backend-integration-shards.json`; ephemeral timing evidence lives
in workflow artifacts and job summaries.

**Testing**: Infrastructure-adapted test-first validation. Before workflow
implementation, `scripts/ci/validate-ci-speed-config.mjs` is created and shown
to fail against the monolithic topology. After implementation it parses the
workflow, verifies the aggregate/fan-out/concurrency/timing contract, and uses
non-executing `vitest list --filesOnly` output to prove exact-once backend
integration shard coverage. Existing repository validation and the PR's own CI
run provide end-to-end evidence. No product surface changes, so new Playwright
coverage is not applicable; the existing e2e gate remains untouched.

**Target Platform**: GitHub Actions `ubuntu-latest` hosted runners.

**Project Type**: Repository infrastructure / continuous-integration topology.

**Performance Goals**: Qualitatively reduce `check` wall-clock latency in the
implementation PR by moving backend integration work to six parallel lanes.
Timing is evidence for the ADR-135 targets (`check ≤ 8 minutes` phase target),
but no hard wall-clock failure is introduced in this slice.

**Constraints**: Preserve full required coverage; no impact selection, smoke
subset, skipped coverage, or test-result cache; stable aggregate context named
exactly `check`; shard count centralized; `fail-fast: false` for shard evidence;
never cancel push runs on `main`/`release/**`; actions remain SHA-pinned;
permissions remain least-privilege; no Docker or Playwright topology changes;
one small PR directly targeting `main`.

**Scale/Scope**: One workflow file reworked, one small checked-in CI config
file, three dependency-free helper/validation scripts, `.gitignore`, and
operator documentation. No database schema, API, importer, frontend, or runtime
application behavior change.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Application | Verdict |
|-----------|-------------|---------|
| I. Single-organization/self-hosted | N/A — repository automation only. | PASS |
| II. Importer-first | N/A — importer contract and importer packages unchanged. | PASS |
| III. Two-level taxonomy | N/A — taxonomy unchanged. | PASS |
| IV. Environment-as-instance | N/A — no catalog environment/model change. | PASS |
| V. Factual vs. meaning layer | N/A — catalog graph and importer data contracts unchanged. | PASS |
| VI. Test-first | Adapted for infrastructure: the static validator is written before the workflow change and must fail first; exact-once shard inventory is validated without executing containers. No product surface changes means new Playwright coverage is not applicable, while existing e2e remains required and untouched. | PASS (explicit adaptation) |
| VII. Observability | Timing instrumentation is part of the feature and emits structured artifacts plus human-readable summaries. No secrets are logged. | PASS |
| Documentation rules | CI topology documentation updates in the same change; no generated docs regions are hand-edited. | PASS |
| Dependency/supply-chain rules | No new package dependency; workflow action references use existing full-SHA pins. | PASS |
| ADR fidelity | Implements ADR-135 slice 1 inside the boundaries of ADR-134 and ADR-031; no ADR amendment needed because no contract surface is extended beyond ratified language. | PASS |

No violations requiring justification.

## Project Structure

### Documentation (this feature)

```text
specs/086-ci-speed-fanout/
├── plan.md                    # This file
├── research.md                # Decision and verification log
├── data-model.md              # Workflow/timing contract entities and invariants
├── quickstart.md              # Validation and PR-evidence runbook
├── contracts/
│   └── ci-check-gate.md       # Check gate, matrix, concurrency, timing contracts
└── tasks.md                   # (/speckit-tasks output)
```

### Source Code (repository root)

```text
.github/
├── workflows/ci.yml                 # MODIFIED — fan-out + aggregate + concurrency
└── ci/backend-integration-shards.json # NEW — single shard-count source (initially 6)

scripts/ci/
├── backend-integration-matrix.mjs   # NEW — emits dynamic matrix JSON from checked-in count
├── evaluate-check.mjs               # NEW — fail-closed aggregate result evaluator
├── write-ci-timing.mjs              # NEW — writes Step Summary row + lane JSON
└── validate-ci-speed-config.mjs     # NEW — structural/coverage validator and test-first oracle

.gitignore                         # MODIFIED — ignore local ci-timing output
docs/branching-and-releasing.md    # MODIFIED — documents stable aggregate/internal topology
scripts/validate-trunk-release-config.sh # MODIFIED only if needed to compose the new validator
```

No `packages/**` application source is planned. The validator may load the
existing `yaml` package through `packages/backend`'s already-declared
dependency, but does not modify backend source, scripts, or runtime behavior.

**Structure Decision**: This is repository-root infrastructure. Workflow logic
stays declarative in `.github/workflows/ci.yml`; small mechanical concerns are
plain Node scripts under `scripts/ci/` so they can be validated locally and in
CI. The dynamic matrix is configuration-driven rather than duplicated YAML.

## Phase 0 research summary

See [research.md](research.md). All material decisions are resolved: aggregate
fail-closed semantics, checked-in dynamic matrix generation, unit/integration
separation, `fail-fast: false`, per-lane timing artifacts, PR-only cancellation,
and static validation. No `NEEDS CLARIFICATION` items remain.

## Phase 1 design artifacts

- [data-model.md](data-model.md) — workflow entities, timing artifact schema,
  shard invariants, and aggregate state transitions
- [contracts/ci-check-gate.md](contracts/ci-check-gate.md) — stable check,
  topology, shard, concurrency, and timing contracts
- [quickstart.md](quickstart.md) — failing-oracle-first validation, local
  checks, PR evidence checks, and cancellation validation

## Post-design Constitution Check

| Gate | Result |
|------|--------|
| Full coverage semantics preserved | PASS — exact-once integration inventory validation plus unchanged e2e/dependency/security gates |
| Stable required gate | PASS — aggregate job id/context remains exactly `check` |
| Test-first adaptation explicit | PASS — validator is created and expected to fail before workflow implementation |
| No forbidden scope | PASS — Dockerfiles, Playwright topology, test selection/caching, hard timing gates, merge automation untouched |
| Supply-chain posture | PASS — no new package dependency and no unversioned action references |
| ADR fidelity | PASS — implements ADR-135 slice 1 without extending ratified boundaries |

## Complexity Tracking

No constitution violations — table omitted.
