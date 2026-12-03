# Quickstart Validation: CI Speed Narrow Viewport Consolidation

**Feature**: `088-narrow-viewport-consolidation`
**Date**: 2026-12-03

This is the validation/run guide for the repository-automation slice. It uses
static validation plus the real Playwright workload; there is no separate
product-stack manual flow because application behavior is intentionally
unchanged.

## Prerequisites

- Repository checkout on branch `088-narrow-viewport-consolidation`
- Node version from `.nvmrc`
- pnpm 9.15.2 or compatible pnpm 9
- Root dependencies installed with `pnpm install --frozen-lockfile`
- Playwright workload dependencies installed with
  `(cd playwright && pnpm install --frozen-lockfile)`
- Docker available for the full workload validation

## 1. Establish the test-first oracle

Before changing `playwright/playwright.config.ts`, create
`scripts/ci/validate-playwright-viewport-config.mjs` and run:

```bash
node scripts/ci/validate-playwright-viewport-config.mjs
```

Expected pre-implementation result: the script fails because
`chromium-narrow` exists, active tests contain narrow-conditioned logic, and
the targeted shell/navigation-drawer coverage is absent. Capture this failure
in implementation notes or the PR description. This is the infrastructure
analogue of a failing regression test.

## 2. Validate static topology after implementation

From the repository root:

```bash
node scripts/ci/validate-playwright-viewport-config.mjs
```

Expected result:

- `playwright.config.ts` has no `chromium-narrow` project
- `chromium-desktop`, `firefox-smoke`, and `webkit-smoke` remain present
- smoke projects retain `@smoke` grep selection
- active test files do not branch on `chromium-narrow`
- explicit narrow overflow and sub-`md` navigation-drawer coverage markers are
  present
- workers/parallelism/retry topology remains unchanged and no shard flags were
  introduced

## 3. Validate effective project inventory without booting the stack

```bash
cd playwright
pnpm exec playwright test --list
```

Expected result:

- no output lines begin with `[chromium-narrow]`
- desktop lines use `[chromium-desktop]`
- Firefox and WebKit smoke lines remain present
- the targeted navigation-drawer test appears under `[chromium-desktop]`

The exact total may evolve with unrelated tests, but relative to the 390-test
baseline the broad 177-test narrow duplicate set is gone while desktop and
smoke inventory remain intentional.

## 4. Run targeted responsive validation in the workload

For a shorter iteration loop while developing the test, the workload runner
forwards extra arguments to `playwright test`:

```bash
cd playwright
pnpm e2e -- --grep "navigation drawer|horizontal overflow"
pnpm e2e:down
```

Expected result: desktop-project tests prove explicit narrow overflow coverage
and below-`md` drawer navigation. This targeted run is an iteration aid only;
it does not replace the full suite.

## 5. Run the complete workload

Before shipping:

```bash
cd playwright
pnpm e2e
```

Expected result:

- the full desktop suite executes once without narrow duplication
- the new/updated responsive assertions pass
- declared-edge provenance, suppression, reconciliation, and retirement tests
  pass with fixed single-project fixture paths
- Firefox and WebKit smoke tests pass with unchanged selection
- no test depends on stale narrow-project state

If a failure occurs, use `pnpm e2e:debug` for diagnosis and `pnpm e2e:down` to
clean up afterward.

## 6. Validate repository checks affected by the change

Because this slice changes workflow validation/config/documentation rather
than application source, run:

```bash
pnpm build
node scripts/ci/validate-ci-speed-config.mjs
node scripts/ci/validate-playwright-viewport-config.mjs
```

If implementation touches package source or package-local files unexpectedly,
run the owning package verification commands required by `AGENTS.md` as well.

## 7. Validate the pull request's own CI evidence

Open the implementation PR targeting `main` and inspect its `CI` run:

- exactly one end-to-end required context named `e2e` represents the full
  browser workload
- no `chromium-narrow` project or test rows appear in the Playwright log or
  report
- `[chromium-desktop]` output includes the targeted navigation-drawer test and
  horizontal-overflow tests
- `[firefox-smoke]` and `[webkit-smoke]` output remains present
- the static validation job runs
  `validate-playwright-viewport-config.mjs` successfully
- no lane fails because a wall-clock budget was exceeded

## Failure handling

- **Validator cannot find responsive markers**: implement the explicit test
  rather than weakening the validator.
- **Narrow references remain**: distinguish stale comments/scaffolding from
  active logic; remove or rewrite both when they misdescribe the contract.
- **Drawer test passes at 768px only because it never opens a drawer**: wrong
  oracle — use the below-`md` activation width required by ADR-108/ADR-135
  Amendment 1.
- **Suppression test cannot find its edge**: inspect mock scenario restoration
  and importer-run completion; do not reintroduce project-conditioned fixture
  selection.
- **Smoke inventory disappears**: restore the `@smoke` grep selection before
  merging; smoke fan-out is a later slice but existing smoke coverage is not
  optional.
