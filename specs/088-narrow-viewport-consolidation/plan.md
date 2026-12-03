# Implementation Plan: CI Speed Narrow Viewport Consolidation

**Branch**: `088-narrow-viewport-consolidation` | **Date**: 2026-12-03 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/088-narrow-viewport-consolidation/spec.md`

## Summary

Implement the third ADR-135 CI-speed slice as a small, reversible Playwright
topology change. The broad `chromium-narrow` project is removed so ordinary
browser journeys execute once in `chromium-desktop` instead of twice. The small
amount of supported narrow-viewport behavior becomes explicit inside desktop
tests: horizontal-overflow assertions deliberately resize to the narrow
boundary, and one targeted shell/navigation-drawer journey exercises the
sub-`md` drawer defined by ADR-108. Importer-edge tests no longer choose
fixture rows based on the removed project, while their underlying provenance,
suppression, reconciliation, and retirement coverage remains intact.

The implementation intentionally excludes Playwright desktop sharding,
browser-smoke fan-out, test retry policy changes, Docker or application source
changes, impact-based selection, test-result caching, and hard wall-clock
correctness gates. The `e2e` job and required context remain stable.

## Technical Context

**Language/Version**: TypeScript for Playwright tests and configuration,
dependency-free Node.js 24 `.mjs` validation scripts, Markdown documentation,
and one narrowly scoped ADR amendment. No application TypeScript source changes
are planned.

**Primary Dependencies**: Playwright 1.64.1 test runner and browser projects,
existing Componode Playwright Compose workload, existing GitHub Actions `CI`
workflow, repository-local static validation scripts. No new package dependency
is planned.

**Storage**: N/A for application data. The isolated PostgreSQL workload remains
an ephemeral/shared e2e fixture; no schema or seed-contract migration is part
of this slice.

**Testing**: Infrastructure-adapted test-first validation. Before changing the
Playwright configuration, `scripts/ci/validate-playwright-viewport-config.mjs`
is created and shown to fail because `chromium-narrow` and project-conditioned
fixture logic still exist. After implementation, the validator statically
checks project removal, stale narrow references, explicit responsive coverage,
and smoke-project preservation. `playwright test --list` verifies the effective
project/test inventory without booting the stack. The complete `pnpm e2e`
workload and the PR's own `e2e` CI run provide behavioral evidence.

**Target Platform**: GitHub Actions `ubuntu-latest` hosted runners and the
repository's Docker Compose Playwright workload.

**Project Type**: Repository test infrastructure / continuous-integration
coverage topology.

**Performance Goals**: Qualitatively reduce `e2e` wall-clock latency by
eliminating the measured duplicate narrow-project execution (177 of 390 listed
tests in the baseline). Timing remains report/review evidence only; no latency
budget becomes a correctness gate.

**Constraints**: Preserve full intentional coverage; no impact selection,
smoke substitution, skipped coverage, cached outcomes, or post-merge escape
hatch; stable required context named exactly `e2e`; Firefox/WebKit smoke
selection unchanged; serial execution inside one shared-state stack unchanged;
no Playwright sharding; no application behavior change; one small PR directly
targeting `main`.

**Scale/Scope**: Playwright config, a focused set of Playwright test files,
one or two mock fixture comments/data references if needed, one static
validation script plus one workflow invocation line, Playwright/coverage/CI
documentation, ADR-135 precision amendment, roadmap status, and spec artifacts.
No database schema, API, importer, frontend runtime, Docker, or release behavior
change.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Application | Verdict |
|-----------|-------------|---------|
| I. Single-organization/self-hosted | N/A — repository automation only. | PASS |
| II. Importer-first | Importer implementation contracts are unchanged; only e2e fixture-selection duplication is consolidated. | PASS |
| III. Two-level taxonomy | N/A — taxonomy unchanged. | PASS |
| IV. Environment-as-instance | N/A — catalog environment/model unchanged. | PASS |
| V. Factual vs. meaning layer | Importer-declared edge behavior remains covered; no product-edge automation or meaning-layer change. | PASS |
| VI. Test-first | Adapted for test infrastructure: the static validator is written before the topology change and must fail first. The changed surface is itself Playwright coverage, so the full workload and PR e2e run are the behavioral tests. | PASS (explicit adaptation) |
| VII. Observability | Existing CI timing/reporting remains in place; no runtime production path is added and no secrets are logged. | PASS |
| Documentation rules | Playwright guidance, coverage governance, CI topology documentation, roadmap status, and generated-doc ownership rules are updated in the same change where applicable. | PASS |
| Dependency/supply-chain rules | No new package dependency; no workflow action version change. | PASS |
| ADR fidelity | ADR-135 says “768px” while ADR-108 defines the drawer as below `md` (`<768px`). The plan ratifies a precision amendment to ADR-135 in the same change rather than silently implementing a contradictory interpretation. | PASS with required amendment |

No violations requiring Complexity Tracking justification.

## Project Structure

### Documentation (this feature)

```text
specs/088-narrow-viewport-consolidation/
├── plan.md                                  # This file
├── research.md                              # Decision and verification log
├── data-model.md                            # Browser-project/coverage entities and invariants
├── quickstart.md                            # Validation and PR-evidence runbook
├── contracts/
│   └── playwright-viewport-gate.md          # Project, responsive coverage, and gate contracts
└── tasks.md                                 # (/speckit-tasks output)
```

### Source Code (repository root)

```text
playwright/
├── playwright.config.ts                     # Remove chromium-narrow project
├── tests/
│   ├── journeys/
│   │   ├── app-shell.spec.ts                # Targeted sub-md navigation-drawer journey (new or equivalent)
│   │   ├── product-map.spec.ts              # Explicit desktop+narrow overflow measurement
│   │   ├── component-relationships.spec.ts  # Existing explicit 768px overflow coverage retained
│   │   ├── bom-importer-edges.spec.ts       # Remove narrow-conditioned slug choice/comments
│   │   └── sbom-file-edges.spec.ts          # Remove narrow-conditioned suppression choice/comments
│   └── importers/
│       ├── docker-declared-edges.spec.ts    # Fixed single suppression fixture path
│       └── kubernetes-declared-edges.spec.ts# Fixed single suppression fixture path
├── tests/README.md                          # Browser-project/responsive authoring guidance
└── coverage-matrix.md                       # Responsive coverage governance

scripts/ci/
└── validate-playwright-viewport-config.mjs  # Static topology/coverage validator

.github/workflows/
└── ci.yml                                   # Invoke the validator in static-build-docs

researches/adrs/
└── ADR-135-ci-speed-topology-and-test-parallelization.md
                                               # Amendment clarifying sub-md drawer width precision

docs/
├── branching-and-releasing.md               # Current e2e project topology
└── roadmap.md                               # Ship status / next CI-speed slice
```

**Structure Decision**: This is a repository-infrastructure feature centered in
`playwright/` with static CI validation in `scripts/ci/` and documentation/ADR
updates in their existing canonical locations. No package under `packages/` is
intentionally modified.

## Phase 0 Research Summary

Research is complete in [research.md](research.md). Key resolved decisions:

1. Remove the project entirely rather than convert it to a curated narrow
   subset; ADR-135 explicitly rejected the subset shape after grilling.
2. Preserve responsive behavior through explicit viewport-resizing desktop
   tests instead of project-wide duplication.
3. Treat “768px” in ADR-135 as the narrow-boundary shorthand: overflow coverage
   uses 768px, while drawer activation must be just below `md` because ADR-108
   defines the drawer only below 768px. This requires an ADR-135 precision
   amendment.
4. Leave the workflow job shape unchanged; there is no separate narrow job in
   GitHub Actions today. The project list is internal to the Playwright runner.
5. Validate removal statically first, then behaviorally through the complete
   Compose workload and the PR's own CI evidence.

## Phase 1 Design Summary

Design artifacts are complete:

- [data-model.md](data-model.md) — browser projects, responsive assertions,
  fixture-selection invariants, and state transitions.
- [contracts/playwright-viewport-gate.md](contracts/playwright-viewport-gate.md)
  — externally visible e2e/project/coverage contract and explicit non-contracts.
- [quickstart.md](quickstart.md) — failing-oracle, static, inventory, local
  workload, and PR-evidence validation guide.

## Constitution Check — Post-Design Re-evaluation

The design remains within all seven principles. The only ADR surface requiring
ratification is the precision conflict between ADR-135's shorthand “768px” and
ADR-108's below-`md` drawer definition; the implementation plan includes an
ADR-135 amendment in the same change. No new dependency, API, schema, runtime
surface, security exception, or coverage reduction is introduced.
