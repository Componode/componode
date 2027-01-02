# Implementation Plan: Import-Run Phase Telemetry Terminal Race

**Branch**: `bugfix/115-import-phase-crash` | **Date**: 2027-01-02 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/115-bugfix-import-phase-crash/spec.md`

## Summary

Make local import-run phase reporting best-effort so fire-and-forget importer
telemetry cannot crash the backend when it races terminal run bookkeeping. The
minimal production change is inside the local worker's `reportPhase` callback:
catch the `updateRun` rejection and log the same warning semantics already
used by the remote-run service (`phase write raced run finalization —
discarded`). The ADR-100 trigger remains untouched and continues to prevent
any late mutation.

Regression coverage comes first in a focused backend integration test. The
test wraps the pg client query path for the exact `currentPhase`-only update,
delays that client-side query until terminal bookkeeping can win, captures
`unhandledRejection`, and proves both process safety and terminal-row
integrity. A second focused test proves active-run phase reporting still
appears while a run is in progress.

## Technical Context

**Language/Version**: TypeScript 6, Node.js 24.

**Primary Dependencies**: Fastify, Kysely, pg, p-queue, Vitest, existing
Testcontainers PostgreSQL integration harness. No new dependency.

**Storage**: PostgreSQL `import_runs`; no schema or migration change.

**Testing**: Backend integration tests with the existing testcontainers harness.
The changed surface is backend import execution; applicable workload-level
validation is the existing Playwright importer/catalog coverage rather than a
new browser-only spec.

**Target Platform**: Linux containers in CI and Docker-capable local dev
machines.

**Project Type**: Web-service backend reliability bugfix.

**Performance Goals**: No measurable runtime overhead beyond one already
occurring database write per phase report; no new polling or background work.

**Constraints**: Preserve ADR-100 terminal immutability; do not change importer
contracts or importer packages; do not reorder terminal bookkeeping; mirror
remote-run warning semantics; no API/OpenAPI surface change.

**Scale/Scope**: One backend service function plus one focused integration test
file and spec artifacts.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Application | Verdict |
|-----------|-------------|---------|
| I. Single-organization/self-hosted | No tenancy or SaaS impact. | PASS |
| II. Importer-first | Importers remain pull-only and DB-free; only executor-side telemetry handling changes. | PASS |
| III. Two-level taxonomy | No taxonomy change. | PASS |
| IV. Environment-as-instance | No catalog modeling change. | PASS |
| V. Factual vs. meaning layer | No importer edge or product hierarchy change. | PASS |
| VI. Test-first | Focused red-first integration regression coverage is mandatory; existing Playwright importer flows are the applicable e2e surface because no UI flow changes. | PASS |
| VII. Observability | Discarded telemetry is logged as a warning with run context; no secrets are logged. | PASS |
| Security/ADR constraints | ADR-100 trigger and terminal immutability are preserved. No SQL raw fragments, endpoint changes, or auth changes. | PASS |

No violations requiring justification.

## Project Structure

### Documentation (this feature)

```text
specs/115-bugfix-import-phase-crash/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   └── import-phase-telemetry.md
└── tasks.md
```

### Source Code (repository root)

```text
packages/backend/
├── src/services/
│   ├── import-run-service.ts       # local reportPhase race handling
│   └── remote-run-service.ts       # existing reference semantics (unchanged)
└── test/integration/
    └── import-run-phase-race.test.ts # focused red-first regression coverage
```

**Structure Decision**: Only `packages/backend` changes. Importer packages,
frontend, API contracts, migrations, and deployment configuration are outside
the blast radius.

## Phase 0 Research Outcome

Research is complete in [research.md](research.md). Resolved decisions:

1. Mirror the remote-run service's warn-and-discard semantics in the local
   worker rather than changing the importer contract or weakening ADR-100.
2. Keep `reportPhase` non-throwing for this race whether the importer awaits
   it or not; phase text is operational telemetry, not import correctness.
3. Force the regression by delaying the `currentPhase`-only pg query client
   side. Delaying before the query reaches PostgreSQL avoids row-lock inversion
   and lets the terminal update win deterministically.

## Phase 1 Design

Design details are in:

- [data-model.md](data-model.md) — the run-state invariant and telemetry boundary
- [contracts/import-phase-telemetry.md](contracts/import-phase-telemetry.md) —
  internal executor telemetry semantics
- [quickstart.md](quickstart.md) — focused validation commands and expected outcomes

## Constitution Check — Post-Design

The design remains within the initial gates. The only production behavior
change is containment of best-effort telemetry failure. ADR-100 continues to
reject terminal mutation at the database boundary; the application now handles
that expected race instead of allowing it to become an unhandled rejection.

## Complexity Tracking

No constitution violations or added architectural complexity.
