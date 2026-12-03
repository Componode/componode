# Playwright Test Layout

All user-testing specs live under this directory and run serially (one
worker) inside whichever guarded workload lane executes them: the default
local `componode-pw` Compose stack or an isolated CI `componode-pw-*` lane
stack.

## Directory conventions

| Directory | Contents |
| --- | --- |
| `infra/` | Stack lifecycle, preflight, network isolation, TLS trust, secret-path, and reporting tests. |
| `data/` | Table-coverage and fixture/lifecycle assertions. |
| `api/` | Request-context checks for paginated endpoints that have no visible UI controls. |
| `journeys/` | Browser journeys for catalog, organization, and administration areas. |
| `auth/` | Password, session, registration, reset, OIDC, and role-matrix tests. |
| `importers/` | Provider mock contract tests and importer run/reconciliation journeys. |
| `monitoring/` | First-instance recovery, URL Check setup, Hub probes, and Import Agent probes. |
| `accessibility/` | axe scans and keyboard assertions on key routes and interaction states. |
| `security/` | No-secret-in-output assertions for UI, reports, logs, and traces. |
| `smoke/` | Cross-browser smoke journeys tagged `@smoke` for Firefox and WebKit projects. |
| `fixtures/` | Shared Playwright fixtures (role-scoped auth, seed helpers). |


## Browser projects and responsive coverage

The workload has one Chromium project, `chromium-desktop` (1280×800), plus
`firefox-smoke` and `webkit-smoke`. There is intentionally no broad
`chromium-narrow` project: ordinary browser journeys must not be duplicated
across desktop-width projects.

Deliberate narrow-boundary behavior belongs in `chromium-desktop` tests that
resize the page explicitly. Horizontal-overflow coverage uses the supported
lower boundary at 768px. The shell navigation drawer is a below-`md`
behavior (ADR-108), so its targeted coverage activates the drawer below
768px — currently 767px. Do not add a broad narrow viewport project for
responsive coverage; add focused assertions beside the affected journey.

## CI sharding and serial in-stack execution

In CI, `chromium-desktop` is sharded by Playwright's built-in file/test
assignment across the centralized desktop matrix. Each shard boots its own
isolated Compose workload, but execution inside that workload remains serial
(`workers: 1`, `fullyParallel: false`). Firefox and WebKit run only the
existing `@smoke` selection in a separate smoke lane; do not add browser
selection flags or extra grep filters to the lane definitions.

Every spec file must therefore be self-contained against the fresh seeded
workload state created by its own lane. Do not rely on execution order or on
state created by another file. When adding cross-browser smoke coverage, tag
that test deliberately with `@smoke`; tagging is the selection mechanism.

## Conventions

- One spec file per journey area; name files `<area>.spec.ts`.
- Tag the subset of journeys intended for Firefox/WebKit with `@smoke` in
  the test title.
- Prefer accessible locators (`getByRole`, `getByLabel`, `getByText`) over
  CSS selectors; reach for test ids only when no accessible name exists.
- Never print or attach secret values. Tests handling passwords, tokens,
  or Credential payloads create them outside traced browser interaction
  where possible.
- Every implemented area must appear in `../coverage-matrix.md`; update the
  matrix in the same change that adds or removes a journey.
