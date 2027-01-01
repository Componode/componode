# Failure Dispositions: Quick Wins and a Green Main

**Date**: 2027-01-01
**Spec**: [spec.md](spec.md)

Each recurring `main` failure category from
`researches/ci-path-aware-and-speed_research.md` must end with one of:

- `already-fixed` — a merged commit already fixed the cause
- `fixed-here` — this feature fixes the still-present cause
- `monitor-intermittent` — targeted evidence did not reproduce it; monitor and
  do not apply a speculative fix or retry

| Category | Observed failure | Disposition | Evidence | Follow-up |
|---|---|---|---|---|
| Fixed-expiry sessions sort | Sessions sort test used fixed expiry dates and began failing when real time passed them | already-fixed | `packages/backend/test/integration/sessions.test.ts` now builds expiries with `Date.now()` offsets (lines around `expiryInDays`); fixed in `85e20902`/#398 after initial test fix `ebca8cf0`. Validation: `docker pull postgres:16.11-alpine && (cd packages/backend && pnpm exec vitest run --config vitest.integration.config.ts test/integration/sessions.test.ts test/integration/openshift-mandatory-target.test.ts test/integration/tls-certificate-import.test.ts)` exited 0 locally. | Monitor normal CI; no further change in this feature. |
| Production audit/new advisory | `pnpm audit --prod --audit-level=high` failed when a new high-severity advisory was published | already-fixed | The observed `ws` DoS advisory batch was remediated in `85e20902`/#398 by moving the tree to `ws` 8.23.4; the same commit evidence is linked under the sessions row. This feature does not treat future trunk audit failures as flaky infrastructure: a new production advisory is a real supply-chain signal that must still fail `main`/daily audit. What changes here is unrelated-PR noise: ordinary PRs without dependency-metadata changes skip the external-state audit under ADR-141 Amendment 1, while pushes, dependency-changing PRs, unknown diffs, and the daily trunk audit still run it. | Remediate future advisories as dependency work; do not suppress trunk/daily audit failures. |
| Concurrent settings toggle race | Concurrent settings toggle returned 500 (`driver has already been destroyed`) | already-fixed | `packages/backend/src/services/settings-service.ts` publishes only fully loaded cache snapshots with a generation guard; regression coverage uses repeated concurrent bursts in `packages/backend/test/integration/openshift-mandatory-target.test.ts`; fixed in `1b8590f4`/#391 after initial fix `0514a64d`. Validation: the combined targeted integration command above exited 0 locally. | Monitor normal CI; no further change in this feature. |
| Missing Postgres image | `No such image: postgres:16.11-alpine` in backend integration infrastructure | fixed-here | `.github/workflows/ci.yml` now runs `docker pull postgres:16.11-alpine` before backend integration tests; local `docker pull postgres:16.11-alpine` resolved digest `sha256:4327b9fd295502f326f44153a1045a7170ddbfffed1c3829798328556cfd09e2`, and the targeted integration command exited 0. | `scripts/ci/validate-ci-speed-config.mjs` cross-checks workflow ordering. |
| TLS certificate import intermittent | TLS certificate import expected one edge, got none | monitor-intermittent | No source/test change made. `packages/backend/test/integration/tls-certificate-import.test.ts` already polls for the post-completion edge pass; the combined targeted integration command above exited 0 locally, so the failure did not reproduce. | Monitor future `main` failures; investigate only with a fresh reproduction. |
| Playwright list-standards intermittent | Playwright list standards failed on retry too | monitor-intermittent | Inspected `playwright/tests/journeys/list-standards.spec.ts` and its git history; no new fix is justified without reproduction. Latest completed `main` CI push run `53145040530` for merge commit `2a2fe57d` succeeded with the unchanged full e2e gate. | Monitor future `main` failures; investigate only with a fresh reproduction and logs. |
| Playwright component-group-detail intermittent | Playwright component group detail failed on retry too | monitor-intermittent | Inspected `playwright/tests/journeys/component-groups.spec.ts` and its git history; no new fix is justified without reproduction. Latest completed `main` CI push run `53145040530` for merge commit `2a2fe57d` succeeded with the unchanged full e2e gate. | Monitor future `main` failures; investigate only with a fresh reproduction and logs. |

## Test-first oracle failures

Initial failing-first evidence captured before implementation:

- `pnpm test:ci-scripts`: exit 1; 77 passed, 2 failed because
  `scripts/ci/detect-dependency-metadata-changes.mjs` and
  `scripts/ci/playwright-desktop-shard-files.mjs` do not yet exist.
- `node scripts/ci/validate-quick-wins-config.mjs`: exit 1; 24 passed, 23
  failed for missing Dependabot grouping/rebase controls, missing daily audit
  workflow, unfiltered/ungated docs work, Scorecard `release/**` behavior, and
  missing CI validator wiring.
- `node scripts/ci/validate-ci-speed-config.mjs`: exit 1 for missing
  15-minute job timeouts, dependency-audit output/gating, PostgreSQL image
  pre-pull, and quick-wins validator wiring.
- `node scripts/ci/validate-docker-cache-config.mjs`: exit 1 for duplicate
  mock build/image identities, missing conditional cache-write policy,
  per-mock cache scopes, missing `.dockerignore` coverage, and missing
  zero-timeout Compose teardown.
- `node scripts/ci/validate-playwright-shard-config.mjs`: exit 1 for missing
  curated shard resolver and continued Playwright `--shard` use.
