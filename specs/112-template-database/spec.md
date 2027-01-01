# Feature Specification: Template Database for Backend Integration Tests

**Feature Branch**: `112-template-database`

**Created**: 2027-01-01

**Status**: Shipped

**Input**: User description: "Template database — faster backend integration tests (profile `startTestDb()` first; keep the helper interface so test files don't change)"

## Overview

This feature implements the next CI/release initiative item after release
safety and the quick-wins batch: faster backend integration validation through
a template database. Its users are the repository maintainer, contributors,
and AI coding agents who currently wait for every backend test file to pay the
same database-container startup and migration cost before exercising the
behavior under test.

The feature has three inseparable constraints. First, the optimization is
evidence-led: the existing test database helper is profiled before it is
redesigned so the implementation confirms whether container startup, migration
execution, or another fixed cost dominates. Second, adoption is transparent:
the helper's call interface and returned capabilities remain stable so existing
test files do not need mechanical rewrites. Third, correctness is preserved:
every test still receives an isolated migrated database, migration-focused
tests retain access to the database states they need, and the full backend
integration coverage contract remains unchanged.

This is test infrastructure and measurement work. It does not implement
change-based test skipping, reduce required validation coverage, change
required check names or rulesets, weaken migration testing, or change product
runtime behavior.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Database setup cost is measured before optimization (Priority: P1)

A maintainer begins the template-database work with credible evidence rather
than an inference. The existing helper is instrumented or exercised in a way
that separates container startup, migration execution, per-call setup, and
cleanup cost across representative backend test runs. The resulting baseline
makes clear which cost is dominant and gives the pull request a comparison
point.

**Why this priority**: The CI research explicitly says container startup plus
migrations as the cause is an inference. Spending effort on the wrong fixed
cost would add complexity without improving feedback.

**Independent Test**: Inspect the recorded baseline evidence before the
redesign. Verify that the measurements distinguish the major phases of helper
setup and are repeated enough to identify a representative cost. Value
delivered: the optimization is justified by measured evidence.

**Acceptance Scenarios**:

1. **Given** the unmodified helper, **When** representative backend tests are
   profiled, **Then** the evidence separately reports container startup,
   migration execution, total helper setup, and cleanup time.
2. **Given** repeated measurements, **When** the baseline is recorded, **Then**
   it includes enough samples to distinguish a representative cost from a
   single noisy run.
3. **Given** the baseline evidence, **When** implementation begins, **Then**
   the dominant fixed cost is explicitly identified in the spec artifacts.

---

### User Story 2 - Test files gain template speed without adoption churn (Priority: P1)

A contributor runs backend tests after the redesign. The same helper call they
already use still returns a database object, container handle, and cleanup
function with the same call signature. Existing test files do not need edits
just to adopt the faster path, yet each helper call receives an isolated
migrated database whose contents cannot leak into another test.

**Why this priority**: More than eighty test files use the helper. A mechanical
migration of call sites would be large, conflict-prone, and easy to get wrong;
transparent adoption makes the optimization safer and easier to review.

**Independent Test**: Inspect the helper interface and the diff of existing
test files, then run representative tests that use the helper. Verify that no
test-file migration is required, that each call is isolated, and that tests can
still use the same returned shape. Value delivered: faster setup without a
large test rewrite.

**Acceptance Scenarios**:

1. **Given** an existing test file that calls the helper with no arguments,
   **When** the redesigned helper is used, **Then** the file compiles and runs
   without changing that call.
2. **Given** two sequential helper calls in one test process, **When** the
   first test writes data and cleans up, **Then** the second helper call sees
   none of the first test's data.
3. **Given** concurrent or overlapping helper calls in one test process,
   **When** databases are created, **Then** each call receives a distinct
   isolated database and no name collision occurs.
4. **Given** the helper's returned object, **When** a test inspects or uses it,
   **Then** the same database, container, and cleanup capabilities remain
   available.

---

### User Story 3 - Template creation and cleanup are safe (Priority: P1)

A maintainer runs a full backend integration shard. One containerized database
server is reused within that test run, the schema migrations are applied once
to a template database, and each helper call copies that template into a fresh
test database. The template itself is never handed to a test, is copied only
while it has no open dependent connections, and all cloned databases,
connections, and containers are cleaned up without leaving the test process
hanging.

**Why this priority**: The performance win comes precisely from reusing the
container and template. If template copying or cleanup is unsafe, the suite
becomes flaky or hangs and the speed improvement is worthless.

**Independent Test**: Run repeated helper lifecycle tests that create multiple
databases, mutate or rewind state in clones, force cleanup, and inspect the
resulting process/database lifecycle. Value delivered: the faster setup is
trustworthy enough for required validation.

**Acceptance Scenarios**:

1. **Given** a test run that makes multiple helper calls, **When** the run
   completes, **Then** schema migration work is performed once for the
   template rather than once per helper call.
2. **Given** the template database, **When** a test uses a helper-created
   database, **Then** the test cannot mutate the template through the returned
   connection.
3. **Given** a template copy operation, **When** it starts, **Then** the
   template has no open connections that would cause the copy to fail.
4. **Given** a test that rewinds or mutates migration state in its own clone,
   **When** another helper call is made, **Then** the new clone still starts
   from the fully migrated template state.
5. **Given** normal or failure-path cleanup, **When** the test process exits,
   **Then** database connections and containers do not keep the process alive
   or leak orphaned test resources.

---

### User Story 4 - Migration-focused tests keep the database states they need (Priority: P1)

A maintainer runs tests that validate schema migrations. Tests that assert the
fully migrated schema continue to use the transparent fast path, while tests
that intentionally start from an empty database, stop at a migration boundary,
or exercise `down`/`up` behavior retain a supported way to control migration
state. The template optimization does not force every migration test into a
fully migrated starting point.

**Why this priority**: Migration tests protect the schema evolution contract.
Losing empty or partially migrated database coverage would weaken product
correctness even if ordinary tests became faster.

**Independent Test**: Run the migration-focused suites and inspect how they
obtain their database state. Verify that fully migrated assertions use the
fast path where possible and boundary/backfill tests can still construct the
required pre-migration state. Value delivered: migration coverage remains as
strong as before.

**Acceptance Scenarios**:

1. **Given** a test that asserts final schema constraints, **When** it uses
   the standard helper, **Then** it starts with the complete current schema.
2. **Given** a test that must apply migrations only up to a historical
   boundary, **When** it runs, **Then** it can still create and control that
   pre-migration state.
3. **Given** a test that exercises rollback and re-application behavior,
   **When** it mutates migration state, **Then** those mutations are confined
   to that test's isolated database.
4. **Given** migration-focused tests, **When** the redesign is reviewed,
   **Then** no migration assertion is deleted or weakened merely to make the
   template approach fit.

---

### User Story 5 - Results are measured honestly within the existing validation contract (Priority: P2)

A maintainer reads the pull request and can see what improved, what did not,
and whether further shard tuning is justified. The implementation records
after-change timings using the same measurement categories as the baseline,
keeps full backend integration coverage, leaves the ratified shard-count range
unchanged unless a separate ADR amendment is made, and explicitly distinguishes
local evidence from CI evidence.

**Why this priority**: Template databases are a means to faster feedback, not
an end in themselves. Honest measurement prevents overclaiming and determines
whether the later change-aware CI spec or shard tuning should come next.

**Independent Test**: Inspect the spec evidence and PR timing report. Verify
before/after comparisons, coverage preservation, shard-topology constraints,
and unmeasured caveats. Value delivered: the repository gains reliable evidence
for subsequent CI decisions.

**Acceptance Scenarios**:

1. **Given** the completed implementation, **When** representative tests are
   profiled again, **Then** the evidence uses the same timing categories as
   the baseline.
2. **Given** before/after measurements, **When** the PR is written, **Then**
   it reports the observed median or otherwise representative change and marks
   unavailable CI measurements as unmeasured.
3. **Given** the backend validation topology, **When** the implementation is
   inspected, **Then** full integration coverage and aggregate required-check
   contracts are unchanged.
4. **Given** any proposal to reduce the shard count below the ratified range,
   **When** it appears, **Then** it is blocked unless the governing ADR and
   validator are amended in the same change; otherwise no such reduction is
   included.

---

### Edge Cases

- The first helper call in a process races with another helper call while the
  container or template is still being created: initialization must be
  coordinated so both callers receive valid isolated databases.
- Two helper calls occur in overlapping or nested test hooks: generated clone
  names must remain unique and cleanup must not drop another caller's active
  database.
- A test fails before its cleanup hook runs: process-level or container-level
  cleanup must limit leaked databases and open sockets as far as the test
  runtime allows.
- The template database cannot be copied because a connection remains open:
  the helper must fail explicitly and clean up rather than silently falling
  back to a slower path that hides the defect.
- A migration-focused test intentionally rewinds schema state: that mutation
  must affect only its clone or manually controlled database, never the
  template.
- A new migration is added: a fresh test run must build its template from the
  current migration set rather than reusing stale schema state across runs.
- Multiple CI shards or local Vitest processes run concurrently: each process
  must have isolated container/template state and must not depend on shared
  mutable state across processes.
- Docker or the PostgreSQL image is unavailable: failures remain explicit test
  infrastructure failures rather than being converted into retries or skipped
  coverage.
- A machine is slow or contended: timing measurements are evidence, not a
  correctness gate, and must not make validation flaky.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Before the helper redesign is implemented, the implementation
  MUST profile the existing helper and record container startup, migration
  execution, total setup, and cleanup timing for representative backend test
  runs.
- **FR-002**: Baseline profiling MUST include enough repeated samples to
  identify representative costs and MUST explicitly state whether container
  startup plus migrations is the dominant fixed cost.
- **FR-003**: The redesigned backend test database setup MUST reuse one
  database server container per applicable Vitest run or shard and MUST apply
  the current schema migrations once to a template database within that run.
- **FR-004**: Each standard helper call MUST create a fresh isolated database
  copied from the current run's migrated template rather than rerunning the
  full migration sequence for that call.
- **FR-005**: The standard helper MUST preserve its existing call signature
  and the semantic shape of its return value: a typed database connection, the
  container handle, and an asynchronous cleanup function.
- **FR-006**: Existing test files MUST NOT require edits solely to adopt the
  template-backed helper behavior.
- **FR-007**: Every helper-created database MUST be isolated so writes,
  rollback experiments, schema mutations, and test data cannot leak into
  another helper-created database or into the template.
- **FR-008**: The template database MUST NOT be exposed as the database used
  by tests, and template copying MUST be protected from open-template
  connection failures.
- **FR-009**: Database names, initialization, and cleanup MUST be safe for
  concurrent or overlapping helper calls within one test process.
- **FR-010**: Cleanup MUST close helper-created database connections, support
  cleanup of app-level connections and background services as it does today,
  drop or otherwise invalidate cloned databases as appropriate, and stop the
  reused container without avoidable process hangs.
- **FR-011**: Failure while creating the container, template, or clone MUST be
  surfaced as an explicit test infrastructure failure with best-effort
  cleanup; it MUST NOT silently skip coverage or hide the cause through
  retries.
- **FR-012**: Migration-focused tests that need an empty database or a
  partially migrated historical state MUST retain a supported way to create
  and control that state.
- **FR-013**: The implementation MUST NOT delete, weaken, or bypass migration
  assertions to accommodate template copying.
- **FR-014**: Full backend integration test coverage MUST remain required and
  unchanged; this feature MUST NOT implement change-based skipping, impact-only
  test selection, smoke-only validation, or additional retries.
- **FR-015**: Required check names, repository rulesets, human merge authority,
  release publication behavior, and the aggregate CI contracts MUST remain
  unchanged.
- **FR-016**: Backend integration shard count MUST remain within the ratified
  six-to-eight range; any reduction below six is out of scope unless the
  governing ADR and validator are amended in the same change.
- **FR-017**: If workflow, validator, or CI topology assertions are altered by
  the implementation, the owning validation scripts and their tests MUST be
  updated in the same change.
- **FR-018**: New or changed helper behavior MUST be covered by tests written
  before the implementation, including template reuse, clone isolation,
  migration-state compatibility, concurrent helper calls, and cleanup.
- **FR-019**: After implementation, representative tests MUST be profiled
  again with the same measurement categories used for the baseline.
- **FR-020**: The pull request and spec evidence MUST report before/after
  observations, distinguish local measurements from CI measurements, and mark
  unavailable measurements as unmeasured rather than estimating them as fact.
- **FR-021**: The feature MUST NOT change product runtime behavior, public API
  endpoints, importer behavior, frontend workflows, database migrations, or
  the application schema.
- **FR-022**: The PostgreSQL image/version used by backend tests MUST remain
  explicit and consistent with the existing validation infrastructure.

### Key Entities *(include if feature involves data)*

- **Baseline timing profile**: The pre-change measurement record separating
  container startup, migration execution, setup, cleanup, sample count, and
  environment.
- **Template database**: The per-test-run fully migrated schema source copied
  to create isolated test databases; it is not itself a mutable test fixture.
- **Test database clone**: A fresh database copied from the template for one
  helper call, isolated from other clones and safe for destructive test
  behavior.
- **Shared test container lifecycle**: The startup, reuse, connection cleanup,
  and shutdown lifecycle for the database server used within one test process.
- **Migration-controlled database**: An empty or partially migrated database
  intentionally constructed by migration-focused tests outside the fully
  migrated template fast path.
- **After-change timing evidence**: Post-implementation measurements comparable
  to the baseline, including environment, sample count, observed effect, and
  unmeasured caveats.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: The baseline evidence contains at least 3 repeated representative
  measurements and separates 100% of the required categories: container
  startup, migration execution, total helper setup, and cleanup.
- **SC-002**: 100% of existing standard helper call sites adopt the redesigned
  behavior without edits required solely for adoption, and the helper keeps 1
  zero-argument call signature with the same returned capabilities.
- **SC-003**: In a test run that makes multiple standard helper calls, full
  schema migration executes exactly once per shared test-run container while
  each helper call receives its own isolated database.
- **SC-004**: Representative repeated helper setup measurements after the
  change show at least a 50% reduction in median setup cost compared with the
  baseline, excluding one-time shared container/template initialization when
  that initialization is separately reported.
- **SC-005**: Isolation tests demonstrate 0 data or schema-state leaks across
  helper-created databases and 0 mutations of the template caused by test
  clones.
- **SC-006**: 100% of migration-focused assertions present before the feature
  remain covered, including at least one empty or partially migrated database
  path where such coverage already exists.
- **SC-007**: Backend integration validation executes 100% of the same test
  inventory after the change, with 0 additional retries and 0 change-based
  test skips introduced.
- **SC-008**: The backend integration shard count remains between 6 and 8
  inclusive, and required check names/rulesets change by 0.
- **SC-009**: The PR reports before/after measurements for 100% of the
  baseline categories that are observable in the final environment and
  explicitly marks every unavailable CI measurement as unmeasured.
- **SC-010**: The final diff contains 0 product runtime API, importer,
  frontend workflow, application schema, or database migration changes.

## Assumptions

- The primary users are repository maintainers, contributors, and automation
  agents rather than product end users.
- "Vitest run or shard" means one backend test process as invoked by the
  existing local or CI validation lanes; separate CI shards do not share a
  container or template.
- A modest amount of helper-internal complexity is acceptable if it avoids
  mechanical edits across the large existing test suite.
- Existing tests that intentionally bypass the standard helper to construct a
  historical migration state may continue to do so; the redesign must not make
  that impossible.
- The first call in a test process may still pay shared container/template
  initialization cost; the claimed speedup is measured across repeated helper
  calls or a representative multi-file run, not by hiding that fixed cost.
- Reducing backend integration shards below six is not part of this feature
  unless separately ratified; the likely outcome of this feature is evidence
  for a later tuning decision.
- No public product documentation page is expected to change because this is
  internal validation infrastructure, but CI operator documentation and spec
  evidence will record how to interpret the measurements.
