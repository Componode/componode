# Research: Template Database for Backend Integration Tests

**Date**: 2027-01-01  
**Feature**: `112-template-database`

## Inputs reviewed

- `researches/ci-path-aware-and-speed_research.md`
- `researches/ci-speed-engineering_research.md`
- `researches/adrs/ADR-135-ci-speed-topology-and-test-parallelization.md`
- `researches/adrs/ADR-140-release-publication-gates.md`
- `researches/adrs/ADR-141-change-aware-validation.md`
- `docs/roadmap.md` CI/release initiative guidance
- `packages/backend/test/helpers/testcontainers.ts`
- Vitest 5.1 `globalSetup`, `provide`/`inject`, isolation, and file-parallelism documentation
- PostgreSQL `CREATE DATABASE` and template-database documentation
- Testcontainers PostgreSQL snapshot implementation in the installed dependency

## Empirical baseline collected before implementation

Measurements were taken on this branch before changing the helper, on the
local Windows/Docker environment with `postgres:16.11-alpine` already present.
They are evidence for causation, not CI latency promises.

### Public helper total-cost samples

Command shape: three sequential `startTestDb()` / `cleanup()` cycles using the
unmodified helper.

| Sample | Total setup | Cleanup |
| --- | ---: | ---: |
| 1 | 5,016 ms | 742 ms |
| 2 | 3,589 ms | 402 ms |
| 3 | 3,533 ms | 412 ms |

Median total setup: **3,589 ms**. Median cleanup: **412 ms**.

### Matching phase-breakdown samples

Because the unmodified helper does not expose internal phases, a temporary
probe faithfully reproduced its algorithm: start the same image, connect, and
apply the same ordered migration files.

| Sample | Container start | Migration execution | Cleanup | Migration count |
| --- | ---: | ---: | ---: | ---: |
| 1 | 3,072 ms | 1,770 ms | 402 ms | 42 |
| 2 | 2,144 ms | 1,157 ms | 425 ms | 42 |
| 3 | 2,468 ms | 1,118 ms | 411 ms | 42 |

Median container start: **2,468 ms**. Median migration execution: **1,157 ms**.
Container start plus migrations therefore accounts for roughly all of the
observed helper setup cost. The roadmap/research inference is confirmed for
this environment.

### Template-clone feasibility probe

A second temporary probe migrated the current schema once, copied it to a
template, cloned that template three times, and dropped the clones.

| Operation | Observed cost |
| --- | ---: |
| Migration execution in scratch database | 1,768 ms |
| Template creation | 117 ms |
| Clone 1 | 101 ms |
| Clone 2 | 93 ms |
| Clone 3 | 84 ms |
| Drop 3 clones | 613 ms total |

A separate probe verified that PostgreSQL 16 accepts
`CREATE DATABASE ... ALLOW_CONNECTIONS false IS_TEMPLATE true`, records
`datistemplate=true`/`datallowconn=false`, and can clone that template.

## Decisions

### 1. Measure first, then optimize

**Decision**: Preserve the baseline above in the spec evidence and implement a
repeatable profiler before the redesign is judged.

**Rationale**: The CI research explicitly labels container startup plus
migrations as an inference. The baseline confirms that inference locally and
provides categories that can be repeated after implementation.

**Alternatives considered**:

- Implement directly from the research estimate: rejected because it would not
  satisfy the roadmap instruction to profile first.
- Optimize only migrations while continuing per-call containers: rejected
  because container startup is the larger measured component.

### 2. Use Vitest `globalSetup` as the per-run lifecycle owner

**Decision**: Start one PostgreSQL container in `globalSetup`, migrate once,
create the template there, pass serializable connection facts with
`project.provide`, and stop the container in global teardown.

**Rationale**: Vitest documents `globalSetup` as running once before test
workers are created. Workers are isolated by default, so module-level state in
`testcontainers.ts` cannot reliably represent one container per run. The
provide/inject mechanism is the supported serializable channel.

**Alternatives considered**:

- `isolate: false` plus module-level lazy state: rejected because it weakens
  process/module isolation across test files and can leak `process.env` and
  module-reset behavior.
- One lazy container per test-file worker: rejected as the primary design
  because Vitest may create a fresh isolated worker per file, recreating much
  of the container fixed cost.
- Testcontainers reusable containers: rejected because lifecycle ownership,
  stale template invalidation, and concurrent local/CI runs become harder to
  reason about.

### 3. Build a dedicated non-connectable template

**Decision**: Migrate the dedicated `componode_migration_scratch` database,
close that connection, then create `componode_migrated_template` with
`ALLOW_CONNECTIONS false IS_TEMPLATE true`.

**Rationale**: PostgreSQL requires that no other sessions are connected to the
source database while copying it. A dedicated non-connectable template makes
the invariant structural rather than procedural and ensures tests cannot
mutate the template even if they guess its name.

**Alternatives considered**:

- Clone directly from the scratch `test` database: rejected because accidental
  connections to that database would make later copies fail and it blurs the
  boundary between migration scratch state and immutable template state.
- Mark only `IS_TEMPLATE true` but leave connections enabled: rejected because
  `IS_TEMPLATE` alone does not provide the same protection against accidental
  connections.

### 4. Allocate one clone per helper call

**Decision**: Every `startTestDb()` call creates a unique database copied from
the template and returns a connection to that clone.

**Rationale**: Existing helper semantics are one independent database per call.
Unique clones preserve isolation for sequential and overlapping calls and make
migration rewind experiments safe.

**Alternatives considered**:

- Restore one shared database through Testcontainers' native
  `snapshot()`/`restoreSnapshot()`: rejected because restore mutates one shared
  database, does not model overlapping helper calls, and requires all callers
  to coordinate around the same mutable database.
- Namespace data inside one database: rejected because it would require broad
  test or application changes and violates the no-adoption-churn constraint.
- Serialize all helper calls and reuse one clone: rejected because it changes
  concurrency behavior and still creates hidden coupling between tests.

### 5. Drop clones during cleanup

**Decision**: After closing the helper pool, app-level pool, and scheduler,
drop the clone with `WITH (FORCE)`; leave the shared server running until
global teardown.

**Rationale**: Dropping preserves the existing cleanup meaning that the
returned database is no longer usable and bounds schema/data accumulation in a
long local run. `FORCE` protects cleanup from a missed auxiliary connection.
The probe shows this cost is real but still small compared with repeatedly
starting containers.

**Alternatives considered**:

- Leave every clone until container removal: faster and simpler, but rejected
  because post-cleanup reconnection remains possible and large local runs can
  accumulate many copied databases.
- Normal non-force drop only: rejected because a missed app connection would
  turn cleanup into a false failure even though the container is disposable.

### 6. Preserve a legacy fallback outside configured Vitest lanes

**Decision**: If Vitest provided context is unavailable, `startTestDb()` uses
the current per-call container-plus-migrations implementation.

**Rationale**: The helper is internal test infrastructure, but preserving a
working fallback avoids surprising direct script/custom-runner use. All
checked-in backend Vitest lanes receive the template path, so the fallback is
not the optimized CI path.

**Alternatives considered**:

- Throw when provided context is absent: rejected because it is a needless
  compatibility break outside the checked-in runner context.
- Lazy cross-process coordination without global setup: rejected as too
  complex for this feature and unnecessary in supported lanes.

### 7. Wire all three backend Vitest configs

**Decision**: Add the same global setup to `vitest.config.ts`,
`vitest.integration.config.ts`, and `vitest.unit.config.ts`.

**Rationale**: The integration config is the CI target; the base config is the
local full-suite path; the unit config contains DB-backed password-reset tests.
This makes behavior consistent across checked-in backend lanes.

**Alternatives considered**:

- Integration config only: lower fixed cost for filtered non-DB lanes, but
  local full-suite runs through the base config would silently use the legacy
  path and would not validate the optimized behavior.
- Conditional/lazy global startup: attractive but unsupported directly by
  Vitest global setup because workers cannot ask the main process to start the
  container later without a bespoke coordination channel.

## PostgreSQL facts that constrain implementation

- `CREATE DATABASE ... TEMPLATE` copies an existing database.
- No other session may be connected to the source database when copying
  starts; new connections to the source are locked out while copying.
- `ALLOW_CONNECTIONS false` prevents connections to the template after it is
  created; PostgreSQL can still use that database as a copy source.
- PostgreSQL identifiers are limited to 63 bytes, so generated clone names
  must be short and controlled.
- `DROP DATABASE ... WITH (FORCE)` is available in the PostgreSQL 16 test
  image and terminates remaining connections while dropping.

## Risks and mitigations

| Risk | Mitigation |
| --- | --- |
| Vitest isolation prevents shared module state | Use supported `globalSetup` + `provide`/`inject`; do not disable isolation. |
| Container object cannot cross worker boundary | Return a lightweight handle implementing the URI/accessor surface tests use; lifecycle remains with global teardown. |
| Template copied while connected | Close migration pool; use dedicated non-connectable template. |
| Worker exits with open clone/control connections | Cleanup closes known pools then force-drops clone; workers finish before global teardown. |
| Migration tests need pre-migration state | Preserve the direct-container bypasses used by migrations 030 and 034; clones isolate rollback experiments. |
| Fixed global setup cost affects non-DB filtered runs | Accepted as small compared with full-lane benefit; documented as a tradeoff. |
| Timing evidence overclaimed | Label local/CI measurements separately and keep latency report-only per ADR-135. |

## Sources

- PostgreSQL `CREATE DATABASE`: https://www.postgresql.org/docs/current/sql-createdatabase.html
- PostgreSQL template databases: https://www.postgresql.org/docs/current/manage-ag-templatedbs.html
- Vitest `globalSetup`: https://vitest.dev/config/globalsetup
- Vitest `provide`: https://vitest.dev/config/provide
- Vitest `fileParallelism`: https://vitest.dev/config/fileparallelism.html
- Vitest `setupFiles`/worker behavior: https://vitest.dev/config/setupfiles.html
