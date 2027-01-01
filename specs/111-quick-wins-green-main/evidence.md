# Evidence: Quick Wins and a Green Main

**Date**: 2027-01-01
**Spec**: [spec.md](spec.md)

This artifact collects implementation and PR evidence. Anything not observed
must remain explicitly unmeasured.

## Timing evidence

Baseline evidence from `researches/ci-path-aware-and-speed_research.md`:

- pull-request CI median wall-clock: 19.2 minutes
- pull-request CI p90 wall-clock: 23.7 minutes
- measured `main` CI pass rate: 85%
- Actions cache before this feature: 12.4 GB active across 1,435 entries with
  a 10 GB limit, causing eviction churn

Implementation-time evidence:

- initial test-first oracle evidence was intentionally red: 77/79 CI-script
  tests passed with exactly the two new helper suites failing;
  `validate-quick-wins-config.mjs` reported 24 checks passed and 23 failed;
  the CI-speed validator reported missing 15-minute timeouts, dependency-audit
  wiring, and PostgreSQL pre-pull checks; the Docker-cache validator reported
  missing shared-mocks/cache-writer checks; and the Playwright-shard validator
  reported the missing curated shard resolver and positional-filter invocation.
- the full recurring-failure validation command
  `docker pull postgres:16.11-alpine && (cd packages/backend && pnpm exec vitest run --config vitest.integration.config.ts test/integration/sessions.test.ts test/integration/openshift-mandatory-target.test.ts test/integration/tls-certificate-import.test.ts)`
  exited 0 locally.
- final structural validation is green locally: 93/93 CI-script tests passed;
  `validate-ci-speed-config.mjs` passed 162 checks,
  `validate-docker-cache-config.mjs` passed 216 checks,
  `validate-playwright-shard-config.mjs` passed 102 checks,
  `validate-playwright-viewport-config.mjs` passed 18 checks,
  `validate-release-safety-config.mjs` passed, and
  `validate-trunk-release-config.sh` passed. The trunk validator was updated
  in the same change so CodeQL retains `release/**` coverage while Scorecard
  is required not to run unsupported release-branch pushes.
- root `pnpm build` passed all 15 workspace build tasks, and the Playwright
  workload TypeScript project passed `pnpm typecheck`.
- backend documentation checks passed for API, importer, schema, sidebar, and
  oracle consistency.

Post-change PR lane timings are **unmeasured** at implementation time because
this artifact is prepared before the feature PR's GitHub Actions run exists.
The PR body must not claim a wall-clock improvement from those timings.

## Cache evidence

Local Buildx Bake resolution with CI-style placeholder environment succeeded:

- build targets exactly: `agent`, `app`, `mock-github`, `runner`
- independent mock-service Bake targets no longer exist

Local Compose image resolution succeeded:

- all eight mock services resolve `componode-pw/mocks:local`
- `app`, `agent`, and `runner` retain separate local identities
- postgres, caddy, and dex remain external pinned images

Actual GitHub Actions cache-hit/eviction improvement is **unmeasured** because
writer-policy behavior can only be observed in GitHub Actions, including a
post-merge `main` writer run.

## Shard-balance evidence

`scripts/ci/playwright-desktop-shard-files.mjs` assigns all 66 spec files
exactly once. Current deterministic line-weighted distribution:

| Shard | Files | Weighted lines |
|---|---:|---:|
| 1 | 22 | 2,829 |
| 2 | 22 | 2,834 |
| 3 | 22 | 2,829 |

This is distribution evidence only. It does not prove equal runtime because
test duration is not inferred from line count.

## Workflow waste evidence

Static validation proves:

- dependency audit is conditional for ordinary pull requests and remains
  fail-closed when diff state is unknown
- daily trunk audit automation exists without a dependency-install step
- docs dependency installation, builds, built-output validation, artifact
  composition, and upload are skipped when `skip_deploy=true`
- docs tag behavior remains configured; GitHub does not evaluate push path
  filters for tag pushes, so tag publication triggers remain intact
- Scorecard no longer triggers on unsupported `release/**` pushes

Real minute savings are **unmeasured** until representative GitHub Actions
runs exist.

## Unmeasured boundaries

The following cannot honestly be claimed from local structural validation:

- broad PR CI latency improvement or attainment of the under-10-minute target
- improved `main` pass rate; this requires post-merge observations over time
- actual cache-hit/eviction reduction
- teardown time reduction in hosted runners
- reduced Dependabot rebase noise; this requires future Dependabot behavior
- whether e2e image build remains the dominant lane cost after these changes

## Cross-job image-sharing decision

Cross-job or cross-workflow image sharing remains **undecided and unimplemented**.
The current change removes duplicate mock identities and cache-write churn but
cannot yet prove whether image builds remain dominant in real CI. Re-evaluate
only after observing the feature PR and post-merge `main` cache behavior.

## Exclusion review

Final implementation-surface review found no changes under `packages/`, no
database migrations, no importer behavior, no product APIs, no frontend
workflows, no repository rulesets, no required-check renames, no merge-queue or
preflight implementation, no template-database implementation, no change-based
test skipping, no retry-count increase, no release publication ordering change,
and no cross-workflow image promotion. The unrelated untracked
`.devin/sec-review_OLD/` files remain excluded.

The implementation surface is limited to CI/release automation workflows,
Dependabot configuration, Docker/Playwright workload orchestration, CI helper
scripts/tests/validators, `docs/branching-and-releasing.md`, `docs/roadmap.md`,
implementation notes on ADR-135/ADR-140/ADR-141, and
`specs/111-quick-wins-green-main/` artifacts. `scripts/validate-trunk-release-config.sh`
was intentionally updated as the same-change oracle for the ratified Scorecard
`release/**` removal.

## Documentation and ADR fidelity

The final diff has no API endpoint, importer, schema, `.env.example`,
production Compose service, frontend workflow, or generated-documentation
source change, so `docs/openapi.yaml`, importer guides, schema docs, sidebar
configuration, and deployment reference regeneration are not required. The
user-facing automation contract is documented in `docs/branching-and-releasing.md`;
the shipped-state inventory is in `docs/roadmap.md`. ADR implementation
back-pointers were added without changing ratified decisions:

- ADR-135 records deterministic curated shard assignment and the narrowed
  cache-writer topology while preserving full inventory, shard count, serial
  in-stack execution, and no registry image promotion.
- ADR-140 records decision 6's failure-disposition evidence and unchanged
  retry counts.
- ADR-141 records the implemented daily/conditional dependency-audit behavior
  while leaving change-based skipping explicitly deferred.
