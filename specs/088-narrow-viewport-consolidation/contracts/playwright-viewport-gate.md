# Contract: Playwright Viewport Gate

**Feature**: `088-narrow-viewport-consolidation`
**Date**: 2026-12-03

This contract is the externally visible repository-automation interface for
spec 088. It is not an application API and does not change `docs/openapi.yaml`.

## Required check context

Consumers: GitHub branch rulesets, release preparation, maintainers, agents.

- The end-to-end correctness context is exactly `e2e`.
- Playwright project names are internal topology and MUST NOT be added to
  branch rulesets as replacements for `e2e`.
- The `check`, dependency-review, and CodeQL gate contracts are unchanged.

## Browser project contract

The Playwright configuration contains these projects:

| Project | Required role | Selection |
|---------|---------------|-----------|
| `chromium-desktop` | Full Chromium journey, importer, accessibility, security, API, data, and infrastructure coverage | Normal suite selection |
| `firefox-smoke` | Firefox smoke evidence | `@smoke` tagged tests |
| `webkit-smoke` | WebKit smoke evidence | `@smoke` tagged tests |

The configuration MUST NOT contain a project named `chromium-narrow` or any
broad replacement project whose purpose is to rerun ordinary browser journeys
at a second viewport.

## Responsive coverage contract

Responsive coverage is deliberate and test-local:

1. Product-map horizontal-overflow coverage remains required and exercises the
   narrow boundary explicitly inside `chromium-desktop`; the default desktop
   width remains covered in the same scenario or an equivalent desktop
   assertion.
2. Component-relationships horizontal-overflow coverage remains required and
   exercises 768px explicitly inside `chromium-desktop`.
3. A targeted shell/navigation-drawer journey resizes below `md` — currently
   767px because ADR-108 defines the drawer below 768px — opens or operates the
   drawer, and uses primary navigation.
4. Narrow assertions MUST be visible in the test body/name. A project-wide
   viewport is not sufficient evidence of intentional coverage.
5. These tests do not expand mobile/tablet scope beyond ADR-108's navigation
   drawer concession and the existing overflow assertions.

## Shared-state execution contract

- The Playwright suite continues to run serially inside one isolated Compose
  workload stack.
- `workers: 1`, `fullyParallel: false`, and retry count remain unchanged in
  this slice.
- No shard index, shard count, matrix lane, or shard-per-stack fan-out is
  introduced.
- Firefox/WebKit smoke selection remains grep/tag based.

## Importer-edge fixture contract

Declared-edge tests that previously selected durable suppression targets based
on `chromium-narrow` MUST use one explicit target in the single full Chromium
project.

- Active test logic MUST NOT compare `testInfo.project.name` or any other
  value to `chromium-narrow`.
- Suppression tests still prove that a hidden importer edge is not recreated
  by subsequent completed runs.
- Survival assertions still prove at least one other declared edge remains
  exactly once.
- Mock fixture entries that are no longer named for project-specific behavior
  may remain only as generic graph breadth; comments must not describe them as
  narrow-project scaffolding.

## Static validation contract

`node scripts/ci/validate-playwright-viewport-config.mjs` is the cheap
pre-flight oracle. It MUST fail when any of the following are true:

- `chromium-narrow` is defined in `playwright.config.ts`.
- An active Playwright test file contains logic conditioned on
  `chromium-narrow`.
- Required smoke projects are absent or their `@smoke` grep selection is
  removed.
- Explicit responsive coverage markers are absent.
- Playwright sharding or retry-policy changes are introduced in this slice.

The static validator is necessary but not sufficient; the full Compose e2e
suite remains the behavioral gate.

## Workflow evidence contract

A valid implementation PR run shows:

- required context `e2e` evaluates the complete run;
- no `chromium-narrow` tests appear in Playwright output/reporting;
- `chromium-desktop` includes the targeted navigation-drawer and overflow
  coverage;
- Firefox/WebKit smoke tests still execute;
- no wall-clock budget failure exists.

## Explicit non-contracts

The following are not part of this slice and must not be inferred:

- Playwright desktop sharding or browser-smoke fan-out;
- per-test namespaced seed data or broader test-isolation redesign;
- cached test outcomes or impact-based selection;
- mobile/tablet product support beyond the ADR-108 navigation drawer;
- hard wall-clock correctness gates;
- application UX/API/backend behavior changes;
- Docker build or workload startup optimizations.
