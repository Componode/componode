# Data Model: CI Speed Narrow Viewport Consolidation

**Feature**: `088-narrow-viewport-consolidation`
**Date**: 2026-12-03

This feature does not add application storage or database entities. Its model
describes test-topology objects and the invariants that validation must enforce.

## Entities

### Browser project

A Playwright project executing a defined subset of the end-to-end suite.

**Fields**:

- `name`: stable project identifier
- `browser`: browser family/device profile
- `defaultViewport`: viewport applied at browser-context creation
- `testSelection`: full suite or tag-based subset
- `role`: full journey coverage or cross-browser smoke evidence

**Allowed project set after this feature**:

| Name | Role | Selection | Default viewport |
|------|------|-----------|------------------|
| `chromium-desktop` | Full Chromium journey/accessibility/security/importer coverage | All non-smoke-filtered tests | 1280×800 |
| `firefox-smoke` | Cross-browser smoke evidence | `@smoke` tagged tests | Desktop Firefox default |
| `webkit-smoke` | Cross-browser smoke evidence | `@smoke` tagged tests | Desktop Safari default |

**Validation rules**:

- No project named `chromium-narrow` exists.
- No additional broad viewport-duplicating Chromium project exists.
- Firefox and WebKit smoke `grep` selection remains tag-based and unchanged.
- The project set is internal topology; branch protection still consumes only
  the aggregate `e2e` job context.

### Responsive assertion

A deliberate browser-test assertion about supported behavior at a narrow
viewport.

**Fields**:

- `surface`: shell/navigation drawer, product map, or component relationships
- `width`: explicit viewport width in CSS pixels
- `height`: explicit viewport height in CSS pixels
- `activationBoundary`: whether the width is exactly 768 or below-`md` (`<768`)
- `evidence`: no horizontal overflow, drawer opens, navigation works, or focus
  remains usable

**Validation rules**:

- Horizontal-overflow coverage for supported surfaces exercises 768px
  explicitly inside `chromium-desktop`.
- Navigation-drawer coverage exercises the below-`md` activation boundary
  (currently 767px) because ADR-108 defines the drawer below 768px.
- Responsive assertions are identifiable in the test body/name and do not rely
  on project-wide viewport duplication.
- A test-local viewport change does not define a new supported mobile/tablet
  product surface beyond ADR-108.

### Full-suite execution inventory

The flattened list of tests selected by a browser project in one e2e run.

**Invariants**:

- Ordinary browser journeys execute once, normally in `chromium-desktop`.
- API, infrastructure, data, security, accessibility, importer, and journey
  coverage that ran in desktop before consolidation still runs in desktop.
- Tagged smoke journeys selected by Firefox/WebKit before consolidation remain
  selected by the same projects after consolidation.
- The removed narrow project contributes zero unique non-viewport coverage.

### Project-conditioned fixture workaround

Test logic that chooses different persistent slugs, suppression targets, or
fixture identities solely because the same test file previously executed in
both desktop and narrow projects.

**Validation rules**:

- Zero active test files branch on equality with `chromium-narrow`.
- Docker/Kubernetes declared-edge suppression tests use one fixed hide target.
- SBOM-file and GitHub/BOM importer-edge tests use one fixed hide target per
  file while retaining other edges as survival/depth evidence.
- Stable labels or retry keys may include a project name for uniqueness, but
  must not encode narrow-versus-desktop behavioral selection.

### Stable e2e gate

The GitHub Actions job/check context representing complete end-to-end
validation.

**Validation rules**:

- Job id/check context remains exactly `e2e`.
- The job remains a single serial workload-stack execution in this slice.
- The job does not use matrix sharding or project-aware fan-out.
- Timing remains report/review evidence only.

## State transitions

### Browser project consolidation

```text
before: desktop full suite + narrow duplicate browser suite + smoke subsets
  └─ remove narrow project
       └─ after: desktop full suite with explicit responsive assertions
            + unchanged smoke subsets
```

### Responsive assertion execution

```text
desktop browser context starts at 1280×800
  ├─ optional assertion at desktop width
  └─ test explicitly resizes to 768px or sub-md width
       └─ assertion evaluates the intended narrow behavior
```

### Fixture suppression consolidation

```text
before: desktop hides fixture A; narrow hides fixture B
  └─ narrow project removed
       └─ after: single full Chromium run hides one fixed fixture
            while at least one other declared edge survives as evidence
```

## Non-entities / explicit exclusions

- No database schema or migration.
- No runtime application state.
- No wall-clock budget object.
- No shard index/count objects; those belong to the later Playwright sharding
  slice.
- No test-result cache key or impact-selection rule.
