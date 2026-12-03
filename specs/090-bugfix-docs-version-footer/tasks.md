# Tasks: Documentation version footer

**Input**: Design documents from `/specs/090-bugfix-docs-version-footer/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/docs-build-identity.md, quickstart.md

**Tests**: Included as infrastructure regression oracles. The generated-output validator must exist before rendering/workflow implementation and must fail against the current unversioned output.

**Organization**: Tasks are grouped by user story to enable independent implementation and testing of each story.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: Which user story this task belongs to (US1, US2, US3)
- Include exact file paths in descriptions

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Establish the failing regression oracle before changing rendering or publishing behavior

- [X] T001 Create `scripts/ci/validate-docs-build-identity.mjs` as a Node-stdlib generated-output validator accepting `--dist`, `--track`, `--version`, and `--source`; validate strict production version/tag consistency, strict development `main@<sha12>` shape, required arguments, exact expected labels in `index.html` and `quickstart.html`, absence of wrong-track identity, and explicit non-zero mismatch failures per `specs/090-bugfix-docs-version-footer/contracts/docs-build-identity.md`
- [X] T002 Run `pnpm docs:build` and then `node scripts/ci/validate-docs-build-identity.mjs --dist docs-site/.vitepress/dist --track production --version 1.1.0 --source v1.1.0` before implementation, capturing the expected failure that proves the current generated output has no production identity
- [X] T003 Run negative oracle checks from `specs/090-bugfix-docs-version-footer/quickstart.md` Scenario 5 before implementation to confirm malformed production source and malformed development source fail before output inspection

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Implement shared metadata formatting and footer rendering used by both public documentation tracks

**⚠️ CRITICAL**: No user-story workflow wiring can begin until this phase is complete

- [X] T004 Create `docs-site/.vitepress/docs-build.ts` as a pure helper that normalizes partial/absent metadata to `Local documentation build` and formats exactly `Production documentation • Componode v{appVersion} • source {source}` or `Development documentation • declared app v{appVersion} • source {source}` when complete track metadata is present
- [X] T005 Update `docs-site/.vitepress/config.ts` to read `VITE_DOCS_TRACK`, `VITE_DOCS_VERSION`, and `VITE_DOCS_SOURCE`, prefix `themeConfig.footer.message` with the formatted identity from `docs-site/.vitepress/docs-build.ts`, and preserve all existing `DOCS_BASE`/`DOCS_DEV` behavior
- [X] T006 Create `docs-site/.vitepress/theme/Layout.vue` that extends the default theme layout and renders the same formatted identity as escaped text in the supported `doc-footer-before` slot using client-exposed `import.meta.env.VITE_DOCS_*` values
- [X] T007 Update `docs-site/.vitepress/theme/index.ts` to register `Layout.vue` while preserving `vitepress-openapi` theme enhancement
- [X] T008 Update `docs-site/.vitepress/theme/custom.css` with subtle `.docs-build-identity` typography/spacing consistent with the existing docs theme
- [X] T009 Run `pnpm docs:build` and `node scripts/ci/validate-docs-build-identity.mjs --dist docs-site/.vitepress/dist --track local` after foundational rendering, fixing the implementation until the local fallback appears in both sampled generated pages

**Checkpoint**: Shared rendering works locally — public-track workflow wiring can now begin

---

## Phase 3: User Story 1 - Production readers identify the released version (Priority: P1) 🎯 MVP

**Goal**: Build and validate production documentation with release version and immutable release source identity

**Independent Test**: A production-shaped local build and generated-output validation show `Production documentation • Componode v1.1.0 • source v1.1.0` on landing and nested documentation pages, and workflow production metadata is fail-closed against tag/version mismatch

### Implementation for User Story 1

- [X] T010 [US1] Add a metadata-resolution step to `.github/workflows/docs.yml` after the production/development checkouts that reads `prod-src/package.json` version, requires strict `X.Y.Z`, compares exact `v${version}` with `steps.prodref.outputs.ref`, fails loudly on mismatch, and emits production metadata outputs
- [X] T011 [US1] Pass `VITE_DOCS_TRACK=production`, production `VITE_DOCS_VERSION`, and production `VITE_DOCS_SOURCE` into the production docs build step in `.github/workflows/docs.yml`
- [X] T012 [US1] Add production generated-output validation to `.github/workflows/docs.yml` before artifact composition/deployment using `node dev-src/scripts/ci/validate-docs-build-identity.mjs --dist prod-src/docs-site/.vitepress/dist --track production --version <prod-version> --source <prod-tag>`, preceded before the production build by the legacy-source checkout patch so release tags that predate native rendering still satisfy the same output contract; both scripts may come from the current development checkout
- [X] T013 [US1] Create `scripts/ci/patch-legacy-docs-build-identity.mjs` as a Node-stdlib idempotent checkout patcher that copies only the canonical footer helper/layout into a legacy production checkout, makes targeted fail-closed edits to the legacy VitePress config/theme/stylesheet anchors, leaves already patched input byte-for-byte identical, and never copies release-era navigation or Markdown content forward
- [X] T014 [US1] Validate `scripts/ci/patch-legacy-docs-build-identity.mjs` against the real `v1.1.0` legacy config/theme fixture, proving the first run performs only the intended footer-rendering diff, copied helper/layout files match the canonical implementation, and a second run is byte-for-byte idempotent
- [X] T015 [US1] Run the production-shaped build and validator from `specs/090-bugfix-docs-version-footer/quickstart.md` Scenario 2 locally, confirming both sampled pages contain the exact production identity and no development identity

**Checkpoint**: User Story 1 is complete — production output and workflow validation expose the correct release identity

---

## Phase 4: User Story 2 - Development readers identify trunk provenance (Priority: P1)

**Goal**: Build and validate development documentation with declared version plus exact trunk source revision identity

**Independent Test**: A development-shaped local build and generated-output validation show `Development documentation • declared app v1.1.0 • source main@<sha12>` on landing and nested documentation pages; workflow metadata derives the SHA from `dev-src`, never `github.sha`

### Implementation for User Story 2

- [X] T016 [US2] Extend the metadata-resolution step in `.github/workflows/docs.yml` to read `dev-src/package.json` version, require strict `X.Y.Z`, read the full commit with `git -C dev-src rev-parse HEAD`, require 40 lowercase hexadecimal characters, abbreviate it to 12 characters, and emit development metadata outputs shaped as `main@<sha12>`
- [X] T017 [US2] Pass `VITE_DOCS_TRACK=development`, development `VITE_DOCS_VERSION`, and development `VITE_DOCS_SOURCE` into the development docs build step in `.github/workflows/docs.yml` while preserving `DOCS_BASE=/componode/dev/` and `DOCS_DEV=1`
- [X] T018 [US2] Add development generated-output validation to `.github/workflows/docs.yml` before artifact composition/deployment using `node dev-src/scripts/ci/validate-docs-build-identity.mjs --dist dev-src/docs-site/.vitepress/dist --track development --version <dev-version> --source <main@sha12>`
- [X] T019 [US2] Run the development-shaped build and validator from `specs/090-bugfix-docs-version-footer/quickstart.md` Scenario 4 locally, confirming both sampled pages contain the exact development identity, no production identity, and the existing development banner remains present

**Checkpoint**: User Story 2 is complete — development output and workflow validation expose exact trunk provenance

---

## Phase 5: User Story 3 - Maintainers detect inconsistent release metadata (Priority: P2)

**Goal**: Make publication validation fail closed for inconsistent metadata while keeping local builds honestly labeled

**Independent Test**: Negative validator inputs fail before output inspection; PR static validation proves the local fallback; documentation explains track identity semantics

### Implementation for User Story 3

- [X] T020 [US3] Add a local generated-output validation step to the existing docs build sequence in `.github/workflows/ci.yml` using `node scripts/ci/validate-docs-build-identity.mjs --dist docs-site/.vitepress/dist --track local`
- [X] T021 [US3] Run the negative validation scenarios in `specs/090-bugfix-docs-version-footer/quickstart.md` Scenario 5 and confirm production tag mismatch plus malformed development SHA exit non-zero with explicit messages before generated-output inspection
- [X] T022 [US3] Update `docs/branching-and-releasing.md` Documentation tracks section to explain that production footers show `Componode vX.Y.Z`/release tag identity, development footers show declared version plus `main@<sha12>`, and local builds show `Local documentation build`

**Checkpoint**: User Story 3 is complete — validation is fail-closed and local/public track semantics are documented

---

## Phase 6: Polish & Cross-Cutting Concerns

**Purpose**: Validate the whole bugfix and preserve repository guardrails

- [X] T023 Run all positive and negative validation scenarios in `specs/090-bugfix-docs-version-footer/quickstart.md`, recording exact outcomes for PR evidence
- [X] T024 Inspect the final diff for documentation impact, ADR fidelity, accidental application-source changes, secrets in metadata, and workflow security regressions; confirm no `packages/**` files changed and ADR-134 Amendment 1 accurately records the narrow legacy-production compatibility exception
- [X] T025 Run repository verification appropriate to changed files, at minimum `pnpm build` plus `pnpm --filter @componode/backend docs:api:check`, `docs:importers:check`, `docs:schema:check`, `docs:sidebar:check`, and `docs:oracle:check`
- [X] T026 Update `docs/roadmap.md` in the ship commit to mark `090-bugfix-docs-version-footer` shipped and revise the Next entry so the security/auth batch remains accurately represented with its adjusted spec numbering if necessary
- [X] T027 Flip `specs/090-bugfix-docs-version-footer/spec.md` status from `Draft` to `Shipped` only in the final ship commit after all validation and review loops pass

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: No dependencies — creates and proves the failing oracle first
- **Foundational (Phase 2)**: Depends on Setup and blocks both public-track stories because rendering/formatting must exist before metadata wiring can be validated
- **User Stories (Phases 3-5)**: US1 and US2 both depend on Foundational rendering and share the same metadata-resolution workflow step; US3 depends on their final validation shape
- **Polish (Phase 6)**: Depends on all user stories being complete

### User Story Dependencies

- **User Story 1 (P1)**: Depends on Foundational rendering; production metadata validation is independently testable
- **User Story 2 (P1)**: Depends on Foundational rendering and the metadata-resolution step shape introduced for US1; development output remains independently testable
- **User Story 3 (P2)**: Depends on US1/US2 validation semantics so local and negative checks reflect final behavior

### Within Each User Story

- Oracle/validation expectations precede implementation evidence
- Metadata resolution precedes build environment wiring
- Build environment wiring precedes generated-output validation
- Documentation follows final behavior

### Parallel Opportunities

- T006 and T008 can proceed in parallel because they edit different theme files
- T022 can proceed independently of workflow validation once final labels are stable, but this single-agent run executes sequentially
- Positive production/development local build validations can be run independently after implementation, though they share the same output directory and therefore cannot run concurrently in one checkout

---

## Parallel Example: Foundational theme work

```bash
# These touch disjoint theme files and can proceed together:
Task: "Create docs-site/.vitepress/theme/Layout.vue"
Task: "Update docs-site/.vitepress/theme/custom.css"
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Complete Phase 1: failing generated-output oracle
2. Complete Phase 2: shared formatting/rendering plus local fallback
3. Complete Phase 3: production metadata and validation
4. **STOP and VALIDATE**: production-shaped output shows exact release identity

### Incremental Delivery

1. Add User Story 2 development provenance and validate exact trunk revision identity
2. Add User Story 3 local/negative validation and documentation
3. Complete full quickstart, documentation impact review, verification, roadmap, and ship-status updates

### Single-Agent Strategy

This run is executed by one agent, so tasks proceed sequentially even when marked [P]; [P] annotations preserve review clarity and future parallel execution opportunities.

---

## Notes

- [P] tasks = different files, no dependencies
- [Story] label maps task to specific user story for traceability
- T002 must fail before implementation; do not skip capturing that evidence
- Do not modify application source under `packages/**` for this documentation publishing bugfix
- Do not use runtime DOM injection, hardcoded release versions, generated Markdown edits, `github.sha` as development provenance, or secrets/workflow internals as public metadata
