# Evidence: Template Database for Backend Integration Tests

**Feature**: `112-template-database`  
**Started**: 2027-01-01

This file is the durable implementation and measurement record for the spec.
Local measurements are not CI promises; unavailable CI observations must remain
explicitly unmeasured.

## Baseline evidence

Pre-change measurements were collected before implementation and are recorded
in [research.md](research.md#empirical-baseline-collected-before-implementation):

- public unmodified `startTestDb()` setup samples: 5,016 ms, 3,589 ms, 3,533 ms
  (median 3,589 ms);
- public unmodified `cleanup()` samples: 742 ms, 402 ms, 412 ms (median 412 ms);
- matching phase breakdown: median container startup 2,468 ms and median
  migration execution 1,157 ms across 3 samples with 42 migrations;
- template-clone feasibility probe: template creation 117 ms; clones 101 ms,
  93 ms, and 84 ms; dropping 3 clones 613 ms total.

Preliminary conclusion before repeatable-profiler confirmation: container
startup plus migrations is the dominant fixed cost in this local environment.

## Test inventory and no-adoption-edit baseline

Inventory collected on 2027-01-01 before implementation:

- 134 files under `packages/backend/test/` contain a `startTestDb()` call;
- 131 integration test files exist under `packages/backend/test/integration/`;
- 3 files mention `PostgreSqlContainer` directly:
  - `packages/backend/test/helpers/testcontainers.ts` — the helper itself;
  - `packages/backend/test/integration/component-group-membership.test.ts` —
    direct-container migration 030 historical-backfill path;
  - `packages/backend/test/integration/purl-identity.test.ts` —
    direct-container migration 034 historical-backfill path.

No existing test file is expected to require edits solely to adopt the
redesigned helper. The intentionally new focused helper suite is
`packages/backend/test/integration/testcontainers-template.test.ts`.

## Red-first test evidence

`pnpm --filter @componode/backend exec vitest run --config vitest.integration.config.ts test/integration/testcontainers-template.test.ts`
was run before implementation and failed as expected: 4 failed / 2 passed /
6 total in 36.55 seconds. Expected red evidence included:

- separate per-call containers exposed different ports;
- database names were not unique across concurrent helper calls because every
  legacy container used the same default database name;
- `componodeTestDbHost` and the rest of the shared-template context were not
  provided;
- the shared-server cleanup scenario could not run because the shared context
  did not exist.

The two passing tests were compatibility assertions that legacy independent
containers already satisfy (schema/data isolation and migration rewind
isolation), confirming that the suite is not indiscriminately red.

## Foundational refactor evidence

`packages/backend/test/helpers/migrations.ts` now owns migration-file listing
and ordered execution. The extraction was intentionally behavior-preserving:
same `.ts`/`.js` filtering and sorted execution order. After extraction,
`pnpm --filter @componode/backend exec vitest run --config vitest.integration.config.ts test/integration/health.test.ts`
passed 1/1 in 9.64 seconds, confirming a representative existing helper
consumer still boots, migrates, serves, and cleans up successfully.

## Repeatable profiler baseline

`pnpm --filter @componode/backend exec tsx scripts/profile-test-db.ts --mode legacy --samples 3`
completed before template-backed helper implementation on Windows x64,
Node v24.8.0, using `postgres:16.11-alpine` and 42 migration files:

| Sample | Container ms | Pool ms | Migration ms | Setup ms | Cleanup ms | Container stop ms |
|---:|---:|---:|---:|---:|---:|---:|
| 1 | 3,264 | 1 | 2,750 | 6,015 | 464 | 463 |
| 2 | 2,557 | 0 | 2,176 | 4,733 | 450 | 450 |
| 3 | 2,590 | 0 | 1,127 | 3,717 | 451 | 451 |
| **Median** | **2,590** | **0** | **2,176** | **4,733** | **451** | **451** |

Comparison with the ad hoc evidence in `research.md`: median container startup
was close (2,590 ms vs 2,468 ms); migration execution varied substantially
(1,127–2,750 ms here versus 1,157 ms median in the earlier phase probe), while
pool destruction remained negligible and container stopping dominated cleanup.
Even with that variance, container startup plus migration execution accounted
for nearly all setup time (about 4.0–6.0 seconds of 3.7–6.0 seconds per
sample). The baseline therefore supports the pre-change conclusion that these
two repeated fixed costs are the dominant optimization target. Migration-time
variance is a measurement limitation caused by local Docker/page-cache and
host scheduling effects; medians are reported rather than treating one sample
as a promise.

## Implementation evidence

The shared lifecycle is implemented as follows:

- `test/helpers/testcontainers-global-setup.ts` starts one
  `postgres:16.11-alpine` container per Vitest invocation, migrates a scratch
  database once, creates `componode_migrated_template` from it, marks the
  template non-connectable and `IS_TEMPLATE`, drops the scratch database, and
  provides only serializable host/port/username/password/template/image values
  through Vitest `provide`.
- `test/helpers/testcontainers.ts` preserves the zero-argument `TestDb`
  shape. In shared mode it creates a uniquely named clone, connects the helper
  pool to that clone, returns a facade whose `getConnectionUri()` points at the
  clone, and cleanup drops only that clone. The legacy per-call container path
  remains as a fallback when no shared context exists.
- The global setup is wired into all three backend Vitest configs.

Focused green run:
`pnpm --filter @componode/backend exec vitest run --config vitest.integration.config.ts test/integration/testcontainers-template.test.ts`
passed 6/6 tests in 11.90 seconds. This covered the stable interface, one
shared endpoint with distinct clone names, row/schema isolation, concurrent
clone creation, template metadata and non-connectability, migration rewind
isolation, idempotent clone cleanup, and continued server usability.

## Unmeasured caveats

- CI latency, cache, pass-rate, and runner-minute effects are unmeasured until
  observable in a pull request or post-merge sample.


## Representative unchanged-consumer evidence

`pnpm --filter @componode/backend exec vitest run --config vitest.integration.config.ts test/integration/auth.test.ts test/integration/components.test.ts test/integration/import-reconciliation.test.ts`
passed all 3 files / 42 tests in 32.04 seconds without editing those test
files. These consumers exercise the important compatibility path that copies
`testDb.container.getConnectionUri()` into `DATABASE_URL`; the facade therefore
correctly exposed clone-specific URIs to the application under test.


## Lifecycle hardening evidence

Contract review corrected one mismatch before broader validation: the shared
container facade's `stop()` is now a no-op rather than clone cleanup, matching
`contracts/test-db-helper.md`; shared-container lifetime belongs only to Vitest
global teardown. Reviewed invariants:

- no test receives the scratch or template database;
- the template is created only after the migration pool closes;
- template context creation/clone creation failures are explicit rather than
  silently falling back;
- clone identifiers are generated as controlled 37-byte `itdb_<32hex>` names
  and all SQL identifiers are double-quoted with quote escaping;
- provided context values are serializable and never logged;
- setup failure best-effort closes clients/pools and stops the partial
  container;
- clone cleanup drops only the clone `WITH (FORCE)` and never stops the shared
  container.

Repeated overlap/stability run:
`pnpm --filter @componode/backend exec vitest run --config vitest.integration.config.ts test/integration/testcontainers-template.test.ts --repeats 3`
completed with exit code 0 in 17.32 seconds; all 6 focused tests passed under
Vitest's repeat mechanism. The concurrent allocation test itself creates three
clones concurrently and asserted unique usable database names.

Migration-state mutation batch:
`pnpm --filter @componode/backend exec vitest run --config vitest.integration.config.ts test/integration/hub-targets-kind-migration.test.ts test/integration/hub-targets-rename-migration.test.ts test/integration/openshift-provider-migration.test.ts`
passed all 3 files / 10 tests in 13.51 seconds.

Ordinary process-cleanup observation: a separate focused run exited with code
0 after 11,817 ms shell wall-clock time (Vitest-reported duration 10.21 s),
showing the process exited normally rather than hanging on open pools or the
shared container.


## Migration compatibility evidence

Final-schema migration batch:
`pnpm --filter @componode/backend exec vitest run --config vitest.integration.config.ts test/integration/migrations.test.ts test/integration/metadata-migration.test.ts test/integration/bom-suggestions-migration.test.ts test/integration/edge-provenance-migration.test.ts test/integration/observed-topology-migration.test.ts`
passed all 5 files / 36 tests in 19.86 seconds.

Historical direct-container batch:
`pnpm --filter @componode/backend exec vitest run --config vitest.integration.config.ts test/integration/component-group-membership.test.ts test/integration/purl-identity.test.ts`
passed all 2 files / 10 tests in 23.74 seconds. These suites intentionally
construct direct containers so they can create pre-030 and pre-034 schemas,
seed historical rows, and run the backfill migration under test.

Migration-diff review at this implementation checkpoint: `git diff --name-only -- packages/backend/src/db/migrations`
and the corresponding migration-focused test paths produced no tracked-file
changes. No migration assertion was deleted or weakened, no application
migration changed, and the only migration-helper-related test-file addition is
the intentional focused `testcontainers-template.test.ts` suite.


## After-change measurements

`pnpm --filter @componode/backend exec tsx scripts/profile-test-db.ts --mode current --samples 3`
completed on the same Windows x64 / Node v24.8.0 environment:

- one-time initialization: container 3,041 ms, migrations 1,765 ms,
  template creation/protection/scratch cleanup 259 ms, total 5,138 ms across
  42 migrations;
- repeated public `startTestDb()` setup samples: 81 ms, 75 ms, 83 ms
  (median 81 ms);
- repeated public `cleanup()` samples: 268 ms, 39 ms, 38 ms (median 39 ms).

Baseline/current median comparison:

| Measurement | Legacy median | Template median | Reduction |
|---|---:|---:|---:|
| repeated setup | 4,733 ms | 81 ms | 98.3% |
| repeated cleanup | 451 ms | 39 ms | 91.4% |

The local SC-004 target of at least a 50% reduction in repeated setup is met.
The first cleanup sample (268 ms) was an outlier; no cause beyond local Docker
or connection teardown scheduling was inferred. The one-time initialization is
still paid once per Vitest invocation/shard and is intentionally reported
separately rather than amortized away. CI latency, cache behavior, pass rate,
and runner-minute effects remain unmeasured until pull-request or post-merge
observations exist.

## Validation-contract invariant review

`.github/ci/backend-integration-shards.json` still declares
`backendIntegrationShardCount: 6`, inside ADR-135's 6–8 boundary. No workflow
or ruleset file is modified by this branch. `node scripts/ci/validate-ci-speed-config.mjs`
initially exposed a structural drift because the image pin had moved into the
shared context module; the validator was updated to read the centralized
`TEST_DB_IMAGE` constant and to assert both the legacy helper and global setup
use that constant. After the update it initially passed 171 checks, including
full integration inventory coverage, no duplicate shard assignments, exact backend
inventory coverage, no integration/non-integration overlap, unchanged
Playwright retry count, and no wall-clock budget gate. Required check names,
retry counts, and validation topology are unchanged; no change-based skipping
was introduced.


## Documentation updates

`docs/contributing.md` now explains the unchanged zero-argument helper usage,
per-run migrated template, disposable clone isolation, and the separate
direct-container path for historical migration-state tests.
`docs/branching-and-releasing.md` now explains that backend lanes use template
clones as an execution-speed detail while inventory, retries, shard count, and
required-check coverage remain unchanged. `quickstart.md` was reconciled with
the final profiler CLI (`--mode current` and `--mode legacy`) and includes both
historical direct-container backfill suites.


## Full integration validation

`pnpm --filter @componode/backend test:integration` passed the complete local
integration inventory: 132/132 files and 1,036/1,036 tests in 703.12 seconds
of Vitest-measured wall time. The inventory included the new focused helper
suite and the historical direct-container migration suites. No test failure,
unhandled rejection, change-based skip, or post-run process hang occurred.
This duration is a correctness/evidence observation, not a performance promise:
local application behavior and worker module isolation dominate the full lane,
while the profiler separately isolates repeated database setup cost.


## Unit validation

`pnpm --filter @componode/backend test:unit` passed 29/29 files and 224/224
tests in 11.62 seconds when rerun without a competing full integration lane.
An earlier concurrent local validation attempt produced one five-second timeout
in `test/unit/trust-proxy.test.ts`; because the uncontended rerun passed and
the timed-out `trust-proxy` test itself does not call `startTestDb()`, that
observation is recorded as local resource contention rather than a
template-helper regression. The lane
still logs expected `ECONNREFUSED 127.0.0.1:1` orphaned-session reconciliation
warnings from tests that deliberately point `DATABASE_URL` at an unused port.

## TypeScript spot check for added test infrastructure

The six added/changed TypeScript entry points were checked together with strict
repository compiler settings (`strict`, `noUncheckedIndexedAccess`, no unused
locals/parameters, and the base module settings): `scripts/profile-test-db.ts`,
`test/helpers/migrations.ts`, `test/helpers/testcontainers-template-context.ts`,
`test/helpers/testcontainers-global-setup.ts`, `test/helpers/testcontainers.ts`,
and `test/integration/testcontainers-template.test.ts`. The focused check
completed with exit code 0. The package's official `typecheck` script remains
source-only because `packages/backend/tsconfig.json` includes `src` and excludes
`test`.

## CI speed validator

`node scripts/ci/validate-ci-speed-config.mjs` passed all 173 checks after
review hardening. Relevant observations were: the shared PostgreSQL image is explicit
(`postgres:16.11-alpine`); both the helper and global setup use the shared
constant; CI explicitly pre-pulls that image; no selective-test flags
(`--changed`, `--related`, or `--sinceLastRun`) are present; Playwright retries
remain unchanged at 1; the generated backend integration matrix emits exactly
six lanes; shard assignments have no duplicates or extra files; backend
integration shards cover every inventoried integration file; and backend
validation lanes exactly match the complete backend test inventory.


## Legacy fallback cleanup verification

A direct non-Vitest `tsx` probe imported the public helper without shared
context, causing the legacy per-call container fallback. It called the same
handle's `cleanup()` twice; both calls completed and the probe printed
`legacy cleanup idempotence verified` with exit code 0. This verifies the
public handle idempotence contract outside the shared-template fast path.

## Roadmap and oracle validation

`docs/roadmap.md` now lists `112-template-database` in the shipped inventory
with the measured local effect, preserved compatibility boundaries, and
unmeasured CI caveats. The CI/release initiative section now leaves only
change-based skipping as the remaining item. `pnpm --filter @componode/backend docs:oracle:check`
passes with `docs oracle: no drift detected`; the earlier missing-spec-112
roadmap failure is resolved. ADR-135 and `researches/architecture-decisions.md`
also carry the implementation/fidelity back-pointer required because this
feature implements a decision surface ADR-135 had previously deferred.

## Review remediation validation

The first two-axis code review found no spec defects and no hard standards
violations. Its actionable minor standards findings were remediated without
changing the intended behavior: clone creation/drop now share one
maintenance-client helper, both cleanup modes share one idempotent-cleanup
factory, profiler median calculation is shared, the focused test reuses the
shared context type while keeping its independent URI-construction oracle, and
the CI validator now proves both historical direct-container migration suites
use the same PostgreSQL image tag as centralized `TEST_DB_IMAGE`.

Post-remediation checks passed: the focused helper suite again passed 6/6
tests in 11.40 seconds; a one-sample current-mode profiler smoke run completed
with exit code 0 and an 80 ms clone setup sample; the six added/changed
TypeScript test-infrastructure entry points again passed the strict compiler
spot check with exit code 0; and the CI speed validator passed 173 checks.
The two additional validator checks are the direct-container image consistency
assertions. The full package lane result above was captured before these small
refactors, so the exact post-review implementation was rerun end-to-end; see
“Final ship validation” below.


## Quickstart runbook completion

The applicable validation runbook in `quickstart.md` was executed end-to-end
across the implementation and final-validation passes:

1. The helper-contract inspection command found `export interface TestDb` and
   zero-argument `export async function startTestDb(): Promise<TestDb>` in
   `packages/backend/test/helpers/testcontainers.ts`.
2. The focused helper suite passed 6/6 tests; overlap repeats, migration
   rewind isolation, idempotent cleanup, and ordinary process exit evidence
   are recorded above.
3. The migration-focused batches passed, including both historical
   direct-container backfill suites.
4. Both profiler modes were executed with 3 samples; baseline and current
   medians are recorded above.
5. The representative unchanged-consumer files passed without adoption edits.
6. `pnpm --filter @componode/backend test:integration` passed the complete
   132-file / 1,036-test integration inventory in 703.12 seconds.
7. Final repository validation completed with exit code 0 for every command:
   backend `lint`, `typecheck`, and `build`;
   `node scripts/ci/validate-ci-speed-config.mjs` (173 checks after review hardening);
   `pnpm test:ci-scripts` (93/93 tests); `docs:api:check`,
   `docs:importers:check`, `docs:schema:check`, `docs:sidebar:check`, and
   `docs:oracle:check`; and the root `pnpm build` (15/15 package builds
   successful).

The final full backend package lane, `pnpm --filter @componode/backend test`,
also passed with exit code 0: 163 passed / 1 skipped test files and 1,265
passed / 1 skipped tests in 782.24 seconds. The single skip is the pre-existing
opt-in `test/perf/audit-feed.perf.test.ts` suite, skipped because `PERF` is
not set; it is not a change-based skip introduced by this feature. The complete
integration lane itself had no skipped files or tests.


## Final ship validation

After the review-remediation commit, the exact post-review implementation was
validated again before the ship metadata update. Backend `pnpm lint`,
`pnpm typecheck`, `pnpm test`, and `pnpm build` all completed with exit code 0.
The complete backend package lane passed 163 test files with 1 skipped file and
1,265 tests with 1 skipped test in 774.27 seconds. As before, the only skip is
the pre-existing opt-in performance suite disabled unless `PERF` is set; it is
not change-based skipping introduced by this feature. The strict compiler spot
check covering the profiler, migration helper, shared context/setup modules,
public helper, and focused contract suite also passed with exit code 0.

Root `pnpm build` completed with exit code 0: 15 of 15 package builds
successful in 11.462 seconds (14 cache hits, backend rebuilt). The CI speed
validator passed 173 checks and `pnpm test:ci-scripts` passed 93/93 tests. All
documentation consistency checks passed: `docs:api:check`,
`docs:importers:check`, `docs:schema:check`, `docs:sidebar:check`, and
`docs:oracle:check`. After the full backend lane exited, a Docker spot check
found zero remaining `postgres:16.11-alpine` containers, confirming that the
Vitest-owned shared server was stopped; per-clone database drop behavior is
directly asserted by the focused contract suite. CI latency, cache, and
pass-rate effects remain unmeasured until observed on real CI runs.

## Boundary review

After the implementation commit, the exact inventory from
`git diff --name-only main...HEAD` contains only the expected files: the two
contributor/CI documentation pages, the roadmap entry, the backend profiler,
migration helper, shared template context/setup helpers, stable public helper,
focused integration suite, three backend Vitest configs, the ADR-135 fidelity
note and architecture-decision index entry, the CI speed validator, and
`specs/112-template-database/` artifacts. No product runtime API route,
importer package/manifest/behavior, frontend workflow, application schema file,
or database migration was modified. No required-check name/ruleset
or release workflow changed; the only workflow-adjacent file is
the validator, which now points at the shared image constant rather than the
old helper-local container construction. `.github/workflows/ci.yml` and
`.github/ci/backend-integration-shards.json` are unchanged, retry counts and
six-lane topology are unchanged, and no change-aware skipping was introduced.
The pre-existing untracked `.devin/sec-review_OLD/` files remain outside the
feature inventory and were neither edited nor committed.

## Documentation impact gate review

The feature changes test infrastructure only. It adds/removes/modifies no API
endpoint, permission, public auth behavior, importer manifest or setup field,
database schema/type, core error code, environment variable, Compose service,
or docs-site page/sidebar entry. Therefore `docs/openapi.yaml`, generated API
documentation, importer setup documentation, generated schema documentation,
and sidebar configuration require no content regeneration. The applicable user
and operator documentation updates are the backend test-database note in
`docs/contributing.md`, the CI note in `docs/branching-and-releasing.md`,
the ADR-135 implementation/fidelity note and architecture-decision index
update, and the required roadmap lifecycle update for spec 112. Generated
docs/oracle checks were executed after the roadmap update and all passed, as
recorded in the quickstart completion section.
