# Feature Specification: Change-Based Skipping

**Feature Branch**: `113-change-based-skipping`

**Created**: 2027-01-02

**Status**: Shipped

**Input**: User description: "Change-based skipping"

## Overview

This feature implements the final CI/release initiative item: change-based
skipping, beginning with the ratified report-only phase. Its users are the
repository maintainer, contributors, and AI coding agents who currently pay
the full validation cost even for pull requests that only change research,
specification, agent-instruction, or documentation surfaces.

The feature has two inseparable constraints. First, every pull request must be
classified conservatively from the files it changes so maintainers can see
which validation work *would* be unnecessary under ADR-141. Second, this
feature must not yet skip validation: every existing lane still runs while the
project collects evidence that the classifier is trustworthy. Enforcement is a
separate later change after the required observation period.

This is repository automation, validation evidence, test coverage for workflow
logic, and operator documentation. It does not change product runtime behavior,
required check names, rulesets, retry counts, test inventory, release gates, or
the dependency-audit policy shipped in spec 111.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Pull requests receive a conservative change classification (Priority: P1)

A maintainer opens or reviews a pull request. The validation run classifies
every changed file as inert, documentation-affecting, or full-validation, then
combines those file classifications into one conservative pull-request result.
A research-only or spec-only change is recognized as inert, a documentation
change is recognized as documentation-affecting, and any product, package,
workflow-script, dependency, or unrecognized change forces full validation.

**Why this priority**: Accurate classification is the foundation for every
future skip decision. A classifier that cannot correctly distinguish harmless
surfaces from validation-relevant surfaces would make later enforcement unsafe.

**Independent Test**: Exercise the classifier with representative changed-file
sets before workflow integration. Verify canonical inert, documentation, full,
and mixed inputs without relying on a live pull request. Value delivered: the
project has a deterministic, reviewable definition of what each change affects.

**Acceptance Scenarios**:

1. **Given** only research, specification, agent-instruction, changeset, or
   repository-instruction files, **When** the change set is classified, **Then**
   the pull-request result is inert.
2. **Given** only documentation-site, documentation-source, root Markdown,
   environment-example, or Compose documentation surfaces, **When** the change
   set is classified, **Then** the pull-request result is documentation-affecting.
3. **Given** a product source, package manifest, lockfile, workflow script, or
   unrecognized path, **When** the change set is classified, **Then** the
   pull-request result is full-validation.
4. **Given** a mixture of inert and documentation-affecting files, **When** the
   change set is classified, **Then** the result is documentation-affecting.
5. **Given** a mixture of documentation-affecting or inert files plus any
   full-validation file, **When** the change set is classified, **Then** the
   result is full-validation.

---

### User Story 2 - Report-only mode never reduces validation (Priority: P1)

A contributor opens a pull request that the report classifies as inert or
documentation-affecting. The run clearly shows what would have been skipped
under future enforcement, but every currently required validation lane still
executes with the same inventory, retry policy, required check names, shard
shape, and release evidence semantics as before.

**Why this priority**: ADR-141 requires evidence before enforcement. Skipping
too early would weaken the trunk validation contract before the classifier has
earned trust.

**Independent Test**: Inspect the workflow topology and compare a validation
run's executed lanes with the report's predicted skips. Verify that prediction
and execution are separate and that no required lane is conditional on the
classification during this feature. Value delivered: maintainers gain evidence
without weakening validation.

**Acceptance Scenarios**:

1. **Given** a pull request classified as inert, **When** validation runs,
   **Then** the report identifies the lanes that would be skipped in future
   enforcement while the current run still executes those lanes.
2. **Given** a pull request classified as documentation-affecting, **When**
   validation runs, **Then** the report identifies the documentation-relevant
   work that would remain and the unrelated work that would be skipped, while
   the current run still executes all existing work.
3. **Given** any classification result, **When** required validation topology
   is inspected, **Then** required check names, rulesets, retry counts, test
   inventory, and shard counts are unchanged.
4. **Given** the report-only output, **When** a failure occurs in a lane that
   would have been skipped, **Then** that failure remains visible and blocking
   exactly as it was before this feature.

---

### User Story 3 - Unknown or unsafe inputs fail closed to full validation (Priority: P1)

A maintainer reviews unusual pull requests: the diff cannot be established, a
file is renamed or deleted, the classifier itself is changed, the classifier is
missing from the base branch, or the event is a push or scheduled validation
rather than a pull request. In every case the prediction is conservative:
full validation is required or the event is reported as outside pull-request
classification, and uncertainty is never interpreted as permission to skip.

**Why this priority**: The primary risk of change-based validation is a false
negative — skipping a lane that would have caught the defect. Conservative
failure defaults are the safety property that makes later enforcement possible.

**Independent Test**: Exercise failure and boundary fixtures locally and inspect
workflow behavior for non-pull-request events. Verify that each uncertain input
produces a full-validation prediction with an explicit reason. Value delivered:
the evidence pipeline fails closed rather than silently trusting bad input.

**Acceptance Scenarios**:

1. **Given** a missing, malformed, or unavailable pull-request diff, **When**
   classification runs, **Then** the prediction is full-validation with an
   explicit diff-unavailable reason.
2. **Given** a rename or deletion, **When** the diff is constructed, **Then**
   both the old and new relevant paths are considered rather than allowing the
   old path to disappear through rename detection.
3. **Given** a pull request that edits the classifier or its supporting rules,
   **When** workflow classification runs, **Then** the base branch's classifier
   is used; if it cannot be loaded, the prediction is full-validation.
4. **Given** a push, scheduled run, or other non-pull-request validation event,
   **When** classification runs, **Then** the event is treated as requiring the
   complete validation contract.
5. **Given** an empty or otherwise ambiguous changed-file list, **When**
   classification runs, **Then** the result is not treated as permission to
   skip validation.

---

### User Story 4 - Evidence accumulates for the enforcement decision (Priority: P2)

A maintainer evaluating future enforcement can inspect machine-readable and
human-readable evidence for each pull-request validation run. The evidence
links the exact change and classifier inputs to the predicted class, the lanes
that would run or be skipped, the report-only enforcement mode, and the actual
validation outcomes needed to identify unsafe predictions.

**Why this priority**: ADR-141 conditions enforcement on observed evidence:
thirty pull requests in which nothing that would have been skipped failed
because of the pull request. Evidence that cannot be compared with actual
failures cannot support that decision.

**Independent Test**: Run the report generation against representative fixture
runs and inspect the emitted artifacts. Verify required fields, stable schemas,
human summaries, and run/pull-request correlation without needing a live GitHub
query. Value delivered: the project accumulates comparable evidence instead of
unstructured impressions.

**Acceptance Scenarios**:

1. **Given** a pull-request validation run, **When** classification completes,
   **Then** a human-readable summary shows the predicted class and lane
   decisions.
2. **Given** a pull-request validation run, **When** validation finishes,
   **Then** machine-readable evidence links the run or pull request to the
   base/head revisions, changed-file classification, predicted lane decisions,
   report-only mode, and actual outcomes for the lanes covered by that evidence.
3. **Given** a lane that failed even though future enforcement would have
   skipped it, **When** the evidence is inspected, **Then** that unsafe
   prediction is distinguishable from a safe prediction.
4. **Given** repeated pull-request runs, **When** artifacts are compared,
   **Then** their schema is stable enough for a later maintainer or script to
   count clean-versus-unsafe predictions across the observation period.

---

### User Story 5 - Workflow logic is test-covered and honestly documented (Priority: P2)

A maintainer reviewing the branch can trust that the classifier and workflow
integration are guarded by repository-local tests and validators. Contributor
and operator documentation explains that the feature is report-only, what the
classes mean, why pushes still run everything, and what evidence must accumulate
before enforcement.

**Why this priority**: Workflow logic is easy to regress because pull-request
CI cannot fully exercise every edge before merge. This repository's convention
is to validate CI topology with local executable oracles and document the
operator contract in the same change.

**Independent Test**: Run the CI-script tests and topology validators locally.
Inspect contributor/operator documentation and the roadmap/ADR fidelity notes.
Value delivered: the report-only behavior is reproducible, guarded, and clearly
communicated.

**Acceptance Scenarios**:

1. **Given** the classifier implementation, **When** its tests run, **Then**
   canonical class mappings, mixed-input precedence, renamed/deleted paths,
   empty inputs, malformed inputs, and fail-closed behavior are covered.
2. **Given** the workflow integration, **When** topology validators run,
   **Then** they prove report-only mode does not conditionally skip existing
   validation lanes and does not alter required-check shape.
3. **Given** the CI speed validator, **When** it runs, **Then** it understands
   and guards the new classification/reporting contract in the same change.
4. **Given** contributor or operator documentation, **When** it is inspected,
   **Then** it states that enforcement is not active and does not claim runner
   minute or wall-clock savings before they are measured.
5. **Given** ADR-141 and the roadmap, **When** the branch completes, **Then**
   the implementation note or back-pointer accurately records that only the
   report-only phase shipped.

### Edge Cases

- A pull request changes only files that are both documentation-looking and
  explicitly inert; deterministic precedence must produce one documented result.
- A file is moved from a validation-relevant path into a documentation path;
  the old validation-relevant path must still be considered.
- A pull request contains no changed files or the diff command returns an empty
  result unexpectedly.
- Base or head revisions are missing, malformed, shallow, or otherwise cannot
  be compared.
- The classifier or classification rules are added, edited, renamed, or deleted
  in the pull request being classified.
- The base branch does not yet contain the classifier, as will be true for the
  first implementation pull request.
- Documentation-looking files are read by tests outside the documentation build;
  those tests must remain part of the future docs-class contract.
- A pull request mixes inert files, documentation files, and one unrecognized
  file.
- Path separators or case differences differ across contributor platforms.
- A non-pull-request event has no pull-request base/head pair.
- GitHub artifact upload or summary generation fails after validation has
  otherwise completed; evidence failure must not hide validation failure or
  convert report-only mode into enforcement.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The system MUST classify every changed file path into exactly
  one of the initial ADR-141 classes: inert, documentation-affecting, or
  full-validation.
- **FR-002**: The inert class MUST include research, spec, spec-kit memory,
  agent-instruction folders, changesets, repository agent instructions,
  license, and gitignore surfaces identified by the ratified research while
  treating every unlisted path as non-inert.
- **FR-003**: The documentation-affecting class MUST include documentation
  source/site surfaces, root Markdown documentation not already classified as
  inert, the environment example, and Compose documentation/deployment surfaces
  identified by the ratified research while treating every unlisted path as
  non-documentation.
- **FR-004**: Any path outside the inert and documentation classes MUST be
  full-validation; unrecognized paths must never receive a narrower class.
- **FR-005**: Pull-request-level classification MUST be conservative: any
  full-validation file makes the whole result full-validation; otherwise any
  documentation-affecting file makes it documentation-affecting; otherwise a
  non-empty all-inert change set is inert.
- **FR-006**: Empty, missing, malformed, or otherwise unavailable changed-file
  input MUST produce full-validation with an explicit reason rather than an
  inert or documentation result.
- **FR-007**: Pull-request diffs MUST be constructed without rename detection
  so renamed and deleted source paths remain visible to classification.
- **FR-008**: Pull-request workflow classification MUST execute the base
  branch's classifier rather than trusting a classifier supplied by the pull
  request; failure to load that base classifier MUST produce full-validation
  with an explicit reason.
- **FR-009**: Pushes, scheduled runs, and other non-pull-request events MUST be
  treated as requiring the complete validation contract.
- **FR-010**: This feature MUST remain report-only: classification output MUST
  NOT determine whether any existing validation job, step, matrix entry, test
  file, shard, retry, or required check executes.
- **FR-011**: Report-only mode MUST preserve all existing validation behavior,
  including full test inventory, shard topology, retry counts, required check
  names, ruleset expectations, release evidence semantics, and dependency-audit
  behavior.
- **FR-012**: The system MUST produce a documented predicted lane-decision
  matrix showing which validation capabilities would remain or be skipped for
  inert, documentation-affecting, and full-validation results under future
  enforcement.
- **FR-013**: The prediction model MUST distinguish always-present control or
  required-reporting work from validation capabilities that could eventually be
  skipped, so required check names can remain stable in a later enforcement
  design.
- **FR-014**: Each classified pull-request run MUST emit a human-readable
  summary of the changed-file classes, overall classification, reason, and
  predicted lane decisions.
- **FR-015**: Each classified pull-request run MUST emit durable
  machine-readable evidence containing at least the event identity, pull-request
  or run identity, base/head revisions, classifier source status, enforcement
  mode, per-file classifications, overall classification, reason, and predicted
  lane decisions.
- **FR-016**: Evidence for report-only runs MUST be linkable to actual lane
  outcomes closely enough to identify cases where a lane that future enforcement
  would have skipped nevertheless failed.
- **FR-017**: The evidence schema MUST be stable and documented well enough for
  later comparison across the thirty-pull-request observation period required
  by ADR-141.
- **FR-018**: Classifier behavior MUST be covered by executable tests for
  canonical path mappings, precedence, mixed inputs, rename/delete inputs,
  empty input, malformed input, and fail-closed outcomes.
- **FR-019**: Repository-local CI topology validation MUST be updated in the
  same change to guard the report-only workflow contract and the absence of
  enforcement.
- **FR-020**: The implementation MUST NOT introduce workflow-level path filters
  on required checks or job-level skipping that prevents required check names
  from reporting.
- **FR-021**: CodeQL reporting MUST remain present for both existing analysis
  matrix entries during this report-only feature; any future step-level gating
  design may be described in evidence but MUST NOT be enforced.
- **FR-022**: Documentation MUST explain the report-only classes, conservative
  failure behavior, evidence needed before enforcement, and the fact that no
  runner-minute or wall-clock savings are claimed yet.
- **FR-023**: ADR-141 and the roadmap MUST receive accurate fidelity updates in
  the same change identifying this as the report-only implementation, not
  enforcement.
- **FR-024**: The feature MUST NOT change product runtime code, public API
  behavior, importer behavior, frontend behavior, application schema, database
  migrations, or deployment runtime configuration.

### Key Entities *(include if feature involves data)*

- **Changed File Classification**: One changed path, its normalized form, its
  class, and the rule or reason that produced that class.
- **Pull-Request Classification**: The conservative aggregation of all changed
  file classifications, plus the reason and event/revision identity that produced
  it.
- **Predicted Lane Decision**: A validation capability, whether future
  enforcement would run or skip it for the classification, and whether it is
  always-present control/required-reporting work rather than skippable
  validation.
- **Report-Only Evidence Record**: The durable machine-readable linkage between
  a classification, predicted lane decisions, enforcement mode, validation run
  identity, and actual outcomes relevant to the later enforcement decision.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 100% of canonical inert, documentation, full-validation, and
  mixed-input test vectors produce the classification required by the spec.
- **SC-002**: 100% of empty, malformed, unavailable, or otherwise ambiguous
  classification inputs produce full-validation with an explicit reason.
- **SC-003**: 100% of simulated pull-request classification runs emit complete
  machine-readable evidence with the required identity, classification, reason,
  enforcement-mode, and lane-decision fields.
- **SC-004**: The implementation changes zero product runtime, importer,
  frontend application, schema, migration, public API, or deployment runtime
  files.
- **SC-005**: The implementation changes zero required check names, ruleset
  definitions, retry counts, backend integration shard counts, Playwright shard
  counts, or test inventory entries.
- **SC-006**: In the branch's validation evidence, 100% of previously required
  CI lanes still execute even when fixture or actual classifications predict
  that future enforcement would skip some of them.
- **SC-007**: 100% of non-pull-request workflow classifications are full or
  explicitly outside pull-request classification and therefore do not narrow
  validation.
- **SC-008**: Every unsafe-prediction fixture used in tests is distinguishable
  from a safe prediction in the emitted evidence schema.
- **SC-009**: The pull request honestly states that runner-minute and
  wall-clock savings are unmeasured and not yet realized because enforcement is
  inactive.
- **SC-010**: Repository-local CI script tests and topology validators pass
  with coverage for the new classifier and report-only workflow contract.

## Scope boundaries

This feature is limited to the report-only phase ratified by ADR-141. It does
not enforce skips, add broader change classes, implement a merge queue, change
dependency-review requirements, alter release publication gates, reduce test
inventory, or tune CI latency. Broader classes identified in the research —
repository automation, end-to-end harness, package tests, frontend, and image
changes — remain out of scope until report-only evidence and a later decision
support them.

## Assumptions

- The first implementation pull request cannot load a base-branch classifier
  because the base branch does not yet contain one; it must therefore report a
  conservative full-validation/unavailable-classifier prediction for itself
  while local tests prove the new classifier behavior.
- Report-only evidence can be correlated by run, pull request, and revision
  identifiers even when different workflows emit separate evidence artifacts.
- The aggregate evidence writer executes inside the pull-request workflow
  context and is not tamper-proof evidence against a pull request that also
  modifies the workflow or writer. The base-branch execution boundary applies
  to classifier logic because the classifier cannot judge itself; evidence
  remains maintainer-reviewed observational data, not independent attestation.
- The existing dependency-audit classifier from spec 111 remains a separate,
  narrower supply-chain decision and is not replaced by this feature.
- GitHub artifact retention is sufficient for near-term report-only review;
  no external observability system is required.
- Actual runner-minute savings are not claimed in this phase because every
  lane still runs.
