### ADR-141 — Change-aware CI validation

> **Status:** Ratified
> **Supersedes**: none
> **Amends**: ADR-135

**Context**: ADR-135 forbids impact-only test selection. Every change, including
a research-only PR, therefore runs the full pipeline, which queues against the
Free plan's 20 concurrent jobs. A replay of 40 PRs put the most that path-based
skipping could save at 23% of runner minutes, with 26 of the 40 PRs still
needing everything. Measurements and the class table:
`researches/ci-path-aware-and-speed_research.md`.

**Decision**:

1. **A check may be skipped only when the changed files cannot affect what it
   verifies.** Unmatched paths run everything. Pushes to `main` and
   `release/**` and scheduled runs always run everything.
2. **Start with two classes**: inert (research, specs, agent folders) and docs.
   The docs class keeps the dependency build, the docs checks and the tests
   that read `docs/`. Further classes need their own data.
3. **Required check names stay unchanged.** Skipping happens inside the
   workflows; rulesets are not edited and no required workflow uses `paths`.
4. **Aggregates stay fail-closed.** `skipped` passes only when change detection
   succeeded and declared that lane not required. CodeQL is gated at step
   level, so its matrix check names are still reported.
5. **The classifier cannot judge itself.** It runs from the base branch's copy
   and counts the old path of renamed and deleted files.
6. **Report-only first.** Enforce after 30 PRs in which nothing it would have
   skipped failed because of that PR.
7. **The dependency audit also runs daily on `main`**, alerting through
   GitHub's failure email.

**Consequences**: a wrong class rule can let a defect reach `main`, where the
full push run catches it. A test that starts reading a file outside its
package must be added to the classifier.

**Amendments to earlier ADRs**: ADR-135 decision 1 (no impact-only selection)
is narrowed by decisions 1 and 2 above. ADR-135 decision 2's rule that a
skipped dependency is not success is narrowed by decision 4.

**Rationale**: narrow classes capture the clearest waste (research-only and
docs-only PRs) with the least risk of a wrong skip.

**Alternatives considered**:

- **All classes at once** (frontend, image, e2e harness, package tests):
  deferred until the report-only data exists.
- **Workflow-level `paths` filters**: rejected; a skipped required check stays
  pending and blocks the merge.
- **A preflight job before integration and e2e**: dropped; it slows every green
  PR for about 5% of minutes.
- **Merge queue**: not adopted; strict up-to-date rules remain.
