# Implementation Plan: Template Database for Backend Integration Tests

**Branch**: `112-template-database` | **Date**: 2027-01-01 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/112-template-database/spec.md`

## Summary

Implement the template-database CI initiative with measurement first and no
mechanical migration of the existing backend test suite. The current helper
starts a new Testcontainers PostgreSQL server and applies all 42 migrations
for every `startTestDb()` call. The redesigned validation path starts one
PostgreSQL container per Vitest invocation through Vitest `globalSetup`,
applies the migrations once to a scratch database, copies that result into a
dedicated non-connectable template database, and has each `startTestDb()`
call create a uniquely named database clone from that template.

The helper contract remains `startTestDb(): Promise<TestDb>` with zero
arguments and the same returned semantic shape. Existing tests continue to
read `testDb.container.getConnectionUri()`; in shared-template mode that
method returns the URI of the clone allocated for that helper call. Cleanup
closes the test and application connections as before, drops the clone inside
the disposable shared server, and leaves the shared server running until
Vitest global teardown. Tests running outside the configured Vitest lanes
retain a legacy per-call fallback so helper use does not break outside the
supported test runner context.

The implementation is evidence-led. Baseline measurements recorded before the
redesign confirm the research inference on this workstation: each helper call
cost about 3.5–5.0 seconds, while container startup plus migrations accounts
for nearly all of that cost. A direct probe showed template creation and each
schema clone costing roughly 0.1 seconds after the one-time migration. Final
evidence will repeat comparable measurements after implementation, separate
local from CI observations, and avoid claiming shard-count or CI latency
victories from a single run.

## Technical Context

**Language/Version**: TypeScript 6 test infrastructure, Node.js 24, YAML-free
Vitest configuration, and Markdown specification/evidence artifacts.

**Primary Dependencies**: Vitest 5.1, Testcontainers PostgreSQL 12.2,
`postgres:16.11-alpine`, `pg` 8, Kysely, the existing backend migration files,
and the existing Vitest shard topology. No new package dependency is planned.

**Storage**: Disposable PostgreSQL test containers only. No application schema,
migration, persistent data, or production database behavior changes. A
per-test-run scratch database is migrated once, copied to a dedicated template,
and cloned into per-call test databases.

**Testing**: Infrastructure-adapted test-first validation. Focused integration
tests for the helper are written before implementation and shown to fail
against the current per-call container behavior. They cover shared-server
reuse, clone isolation, distinct concurrent clones, template protection,
cleanup, and preservation of migration-focused behavior. Existing migration
suites and the full backend integration inventory remain regression coverage.
No browser-visible product surface changes, so no new product Playwright spec
is applicable; CI execution of the existing integration lanes is the relevant
end-to-end validation surface.

**Target Platform**: GitHub Actions `ubuntu-latest` hosted runners for CI and
local Windows/macOS/Linux Docker-capable development machines. The helper must
remain compatible with Vitest's default isolated workers and
`fileParallelism: false` integration topology.

**Project Type**: Repository test infrastructure / CI validation acceleration.
No product runtime API, importer, frontend, database migration, or application
schema surface is expected to change.

**Performance Goals**: Materially reduce repeated helper setup cost while
keeping measurement report-only. The feature-local target is at least a 50%
reduction in median repeated setup cost, excluding separately reported
one-time container/template initialization. Timing never becomes a correctness
gate.

**Constraints**: `startTestDb()` keeps its zero-argument signature and return
shape. Existing test files require no adoption edits. Vitest isolation and
`fileParallelism` semantics are not weakened. Full backend integration
coverage remains mandatory. Backend integration shard count remains within
ADR-135's 6–8 range and is not reduced in this feature. Required check names,
rulesets, release gates, retry counts, and product behavior remain unchanged.
Template copying must not depend on open template connections. Failures remain
explicit infrastructure failures; no retry or skip is introduced.

**Scale/Scope**: `packages/backend/test/helpers/testcontainers.ts`, a small
shared migration runner, a new Vitest global-setup helper, the three backend
Vitest configs, focused helper tests, a profiling utility, feature evidence,
and concise contributor/CI operator documentation. Existing test files are
regression consumers rather than mass-edited implementation surface.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Application | Verdict |
|-----------|-------------|---------|
| I. Single-organization/self-hosted | N/A — test infrastructure only; no tenant or SaaS surface. | PASS |
| II. Importer-first | N/A — importer contract and importer packages unchanged. | PASS |
| III. Two-level taxonomy | N/A — taxonomy unchanged. | PASS |
| IV. Environment-as-instance | N/A — catalog environment/model unchanged. | PASS |
| V. Factual vs. meaning layer | N/A — catalog graph and importer data contracts unchanged. | PASS |
| VI. Test-first | Adapted for infrastructure: focused helper integration tests are written before implementation and shown red. Existing migration and integration suites preserve coverage. The changed surface is backend test infrastructure, not a browser/product journey, so new product Playwright coverage is not applicable; existing CI integration/e2e gates remain mandatory. | PASS (explicit adaptation) |
| VII. Observability | Profiling emits non-secret timing facts; helper failures surface explicit infrastructure errors. No credentials or sensitive configuration are logged. | PASS |
| Documentation rules | Contributor/CI operator documentation and feature evidence update in the same change. No generated product documentation region is expected to change. | PASS |
| Dependency/supply-chain rules | No new dependency. The PostgreSQL test image remains explicit at `postgres:16.11-alpine`. | PASS |
| ADR fidelity | Implements the template-database next step anticipated by ADR-135 without changing its 6–8 shard boundary. Does not implement ADR-141 change-aware skipping. | PASS |

No violations requiring justification.

## Project Structure

### Documentation (this feature)

```text
specs/112-template-database/
├── plan.md                              # This file
├── research.md                          # Measurement baseline and design decisions
├── data-model.md                        # Test-infrastructure entities and invariants
├── quickstart.md                        # Validation/evidence runbook
├── evidence.md                          # Final before/after evidence and caveats
├── contracts/
│   └── test-db-helper.md                # Helper and Vitest lifecycle contracts
└── tasks.md                             # (/speckit-tasks output)
```

### Source Code (repository root)

```text
packages/backend/
├── test/
│   ├── helpers/
│   │   ├── migrations.ts                      # Shared migration runner
│   │   ├── testcontainers.ts                  # Stable startTestDb facade + clone lifecycle
│   │   ├── testcontainers-template-context.ts # Provided-context keys/types
│   │   └── testcontainers-global-setup.ts     # Vitest global container/template lifecycle
│   └── integration/
│       └── testcontainers-template.test.ts    # Focused red-first helper coverage
├── scripts/
│   └── profile-test-db.ts                     # Repeatable timing profiler
├── vitest.config.ts                           # Base lane global setup wiring
├── vitest.integration.config.ts               # Integration lane global setup wiring
└── vitest.unit.config.ts                      # Unit lane global setup wiring

docs/
├── contributing.md                          # Concise test-database behavior note
└── branching-and-releasing.md               # CI operator timing/topology note

researches/
├── adrs/ADR-135-ci-speed-topology-and-test-parallelization.md  # Fidelity note for the deferred template redesign
└── architecture-decisions.md                                   # ADR index back-pointer
```

## Phase 0 Research Outcome

Research is complete in [research.md](research.md). Key resolved decisions:

1. The cause inference is confirmed locally. Before modification, three
   `startTestDb()` samples cost 5,016 ms, 3,589 ms, and 3,533 ms. A matching
   manual breakdown measured container startup at 2,144–3,072 ms and migration
   execution at 1,118–1,770 ms per sample, so container startup plus migration
   is indeed the dominant fixed cost.
2. PostgreSQL template cloning is cheap enough to matter. A probe using the
   current migration set measured one-time template creation at 117 ms and
   three clones at 101 ms, 93 ms, and 84 ms. Dropping those three clones cost
   613 ms total. These are local Windows/Docker measurements, not CI promises.
3. Vitest `globalSetup` is the correct lifecycle seam because it runs once
   before workers are created and can pass serializable values with
   `project.provide`; tests read them through `inject`. This preserves the
   integration lane's isolated-worker semantics rather than weakening them
   with `isolate: false`.
4. The template is dedicated and non-connectable
   (`ALLOW_CONNECTIONS false IS_TEMPLATE true`). This makes accidental test
   connections impossible and guarantees the source has no open connections
   when cloned.
5. Each helper call receives a new clone rather than restoring one shared
   mutable database. Testcontainers' native snapshot/restore API was rejected
   for this use because it mutates a single database and cannot represent
   overlapping helper calls safely.
6. Cleanup drops the clone with `WITH (FORCE)` after closing known pools.
   Retaining clones until container teardown would be faster but allows
   post-cleanup reconnection and accumulates copied schema/data for the rest
   of a shard; correctness and explicit cleanup win over the marginal speed
   difference.
7. The three backend Vitest configs all wire the same global setup. The unit
   lane contains DB-backed password-reset tests, the base config is the local
   full-suite path, and the integration config is the CI target. The small
   fixed cost when filtering a pure-unit/contract subset is accepted because
   lazy cross-worker coordination would be substantially more complex.

## Phase 1 Design

### Measurement design

A repeatable `packages/backend/scripts/profile-test-db.ts` utility emits JSON
samples for two modes:

- `legacy`: a faithful local reproduction of the pre-feature algorithm —
  start a container, connect, apply every migration, then clean up — with
  container, migration, setup, and cleanup phases separated.
- `current`: the public `startTestDb()`/`cleanup()` path as currently
  implemented, measuring total setup and cleanup without changing test files.

The baseline artifact records the pre-change measurements already taken on
this branch before implementation. Final evidence reruns the profiler after
implementation and labels any CI latency/pass-rate effects that cannot be
measured before merge as unmeasured.

### Global template lifecycle design

`testcontainers-global-setup.ts` runs once per Vitest invocation:

1. Start `postgres:16.11-alpine` through the existing Testcontainers API.
2. Create the dedicated `componode_migration_scratch` database and execute
   the same ordered migration files currently used by `startTestDb()`.
3. Destroy that migration connection so the scratch database has no known
   active client.
4. Connect to the `postgres` maintenance database and create
   `componode_migrated_template` from the scratch database with
   `ALLOW_CONNECTIONS false IS_TEMPLATE true`.
5. Provide only serializable connection facts to workers: host, port,
   username, password, template database name, and image/version identity.
6. Stop the container in Vitest global teardown. If setup fails, stop the
   partially started container best-effort and rethrow the original error.

No test receives the scratch or template database URI. The container object
remains in the main Vitest process; workers receive only serializable facts.

### Helper clone lifecycle design

`startTestDb()` first attempts to read the provided template context through
Vitest `inject`. When present, it:

1. Generates a lowercase clone name bounded well below PostgreSQL's 63-byte
   identifier limit using `randomUUID()` without hyphen separators.
2. Connects briefly to the `postgres` maintenance database.
3. Executes `CREATE DATABASE <clone> WITH TEMPLATE
   componode_migrated_template OWNER <test-user>` using controlled identifier
   quoting. Identifiers are generated internally or fixed constants, never
   user input.
4. Builds the clone URI and opens the same Kysely/PostgreSQL pool shape tests
   use today.
5. Returns `{ db, container, cleanup }`. `container` is a lightweight shared
   server handle whose `getConnectionUri()` returns the clone URI. It also
   exposes the ordinary host/port/database/username/password accessors used
   by a PostgreSQL container handle. Its `stop()` is intentionally a no-op in
   shared mode because lifecycle ownership belongs to Vitest global teardown.

`cleanup()` is idempotent within one returned handle. It destroys the clone's
Kysely pool, closes the application-level connection pool and stops the
scheduler exactly as the existing helper does, then connects to the
maintenance database and drops that clone `WITH (FORCE)`. It does not stop
the shared container.

When no provided context exists — for example a direct script invocation or
a custom runner that bypasses the checked-in Vitest configs — the helper uses
the legacy per-call implementation. This fallback preserves compatibility;
all checked-in backend Vitest lanes use the template path.

### Migration compatibility design

The migration modules are extracted into a small shared runner used by both
the global template setup and the legacy fallback. Migration ordering and
file selection remain exactly the current lexicographically sorted `.ts`/`.js`
behavior.

Migration-focused tests need no adoption edits:

- final-schema migration assertions continue to use `startTestDb()` and now
  receive a fully migrated clone;
- rollback/re-application suites may still rewind state because they mutate
  only their clone;
- the migration 030 and 034 backfill suites that intentionally need pre-030
  or pre-034 schemas already bypass the helper and control their own
  containers, so their empty / partial migration paths remain intact.

### Test and validation design

The focused `testcontainers-template.test.ts` integration suite is written
before implementation and shown red. It verifies:

1. two helper calls share the same database-server endpoint but receive
   distinct database names;
2. rows and schema mutations in one clone are invisible in another;
3. concurrent calls produce unique usable databases;
4. the template database exists in `pg_database`, is marked non-connectable,
   and is not the database returned to a test;
5. rewinding migration state in one clone does not affect a later clone;
6. cleanup drops the clone while the shared server remains usable;
7. the existing helper return shape remains consumable through
   `container.getConnectionUri()`.

Regression validation then runs representative migration suites and the full
backend integration lane. The existing CI topology validator confirms the
shard inventory and 6–8 shard boundary remain unchanged. No workflow change
is expected, so no new CI structural validator is needed unless implementation
discovers topology drift.

### Documentation and evidence design

`specs/112-template-database/evidence.md` records the baseline, implementation
probe, after-change local measurements, CI observations available in the PR,
and explicit unmeasured caveats. `docs/contributing.md` gains a concise note
that backend DB tests use disposable template clones and that migration-state
tests still control their own containers. `docs/branching-and-releasing.md`
records that integration lane timing improvements are measurement evidence,
not a hard gate, and that shard count remains unchanged.

The roadmap is updated only during ship: the template-database item is marked
shipped and change-based skipping remains next. No application schema,
OpenAPI, importer guide, or generated product documentation update is
expected.

## Post-Design Constitution Check

The design preserves the importer, taxonomy, product-model, auth, API, and
runtime documentation boundaries. It uses test-first infrastructure coverage,
does not add dependencies, does not skip validation, does not introduce
retries, and does not alter required check names or the ADR-135 shard range.
Post-design verdict: **PASS**.

## Complexity Tracking

No constitution violations requiring justification.
