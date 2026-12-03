# Research: Documentation version footer

**Feature**: `090-bugfix-docs-version-footer`
**Date**: 2026-12-03

## Decision log

### D1 — Use build-time environment metadata

**Decision**: Pass public metadata through `VITE_DOCS_TRACK`, `VITE_DOCS_VERSION`, and `VITE_DOCS_SOURCE` when the documentation build runs.

**Rationale**: VitePress configuration executes during the static build and can read `process.env`; Vue/theme code can read public `VITE_*` variables through `import.meta.env`. This makes the identity part of the generated static HTML without runtime DOM mutation or generated Markdown edits.

**Evidence**: Vite's env loading implementation merges `process.env` keys matching the `VITE_` prefix into `import.meta.env`; VitePress documents build-time configuration and default-theme customization. The repository already uses `DOCS_BASE`/`DOCS_DEV` build-time environment variables in `docs-site/.vitepress/config.ts`.

**Alternatives considered**:

- Runtime DOM injection — rejected as fragile and inconsistent with static rendering.
- Generated version files or Markdown includes — rejected because they add drift surfaces and mutate source-like content.
- Hardcoding versions — rejected because it requires manual edits every release/commit.

### D2 — Render in the global footer plus the documentation-footer slot

**Decision**: Keep the identity in `themeConfig.footer.message` for the landing/no-sidebar footer and add a small custom default-theme `Layout.vue` that renders the same identity in the official `doc-footer-before` slot.

**Rationale**: VitePress intentionally hides the global footer when the sidebar is visible. Most project documentation pages use the sidebar, so changing only `themeConfig.footer` would not make the identity reliably visible. The project already has a custom theme entry for `vitepress-openapi`, so adding a thin layout wrapper is a small extension rather than a new customization system.

**Evidence**: VitePress default-theme footer documentation states that the footer is not displayed when the sidebar is visible. The default theme documents `doc-footer-before` as a layout slot. The installed `VPDocFooter.vue` renders that slot inside the standard documentation footer.

**Alternatives considered**:

- Override `.VPFooter.has-sidebar { display: none }` — rejected because it fights upstream layout design and may create full-width/sidebar visual regressions.
- `layout-bottom` only — rejected because it renders below the global footer rather than integrating with the existing footer areas and can duplicate identity on the landing page.
- Doc-only rendering — rejected because the landing page uses the home layout, not the doc-footer slot.

### D3 — Compute metadata independently per checkout

**Decision**: In `docs.yml`, compute production metadata from `prod-src` and development metadata from `dev-src` after both checkouts.

**Rationale**: A push to `main` or a release tag rebuilds both tracks in one combined artifact. `github.sha` and `github.ref` describe the triggering event, not necessarily either checkout. The development identity must come from `git -C dev-src rev-parse HEAD`; the production identity must come from the resolved tag and `prod-src/package.json`.

**Evidence**: `.github/workflows/docs.yml` checks out `prod-src` at the highest stable tag and `dev-src` at `main`, then builds both independently before composing one Pages artifact.

**Alternatives considered**:

- One shared version for both tracks — incorrect because the tracks intentionally document different sources.
- `github.sha` for development — incorrect for tag-triggered combined builds.

### D4 — Validate production tag/version consistency before deployment

**Decision**: Fail the docs build when `prod-src/package.json` version does not exactly match the resolved production tag (`v${version}`), and require strict stable `X.Y.Z` versions.

**Rationale**: ADR-134 already treats the protected tag and declared version as parts of one immutable release artifact set and calls for fail-loud inconsistency detection. Publishing documentation with contradictory version identity would be worse than publishing no update.

**Evidence**: `release-publish.yml` already validates that a checked-out release commit's declared version matches the pending release version. `docs.yml` currently resolves only strict stable `vX.Y.Z` tags as production documentation sources.

**Alternatives considered**:

- Trust the tag without reading package metadata — rejected because the user asked for the application version, whose canonical value is the package version.
- Warn only — rejected because a wrong version is silent misdocumentation.

### D5 — Use an abbreviated development revision in the footer

**Decision**: Validate the full 40-character checkout commit internally but display a 12-character lowercase hexadecimal prefix as `main@<sha12>`.

**Rationale**: A 12-character Git abbreviation is practically unambiguous in this repository, is copy/paste usable, and keeps the footer readable. The validation contract still treats the full checkout revision as authoritative.

**Alternatives considered**:

- Full 40-character SHA in the footer — exact but visually noisy.
- Short 7-character SHA — common, but less collision-resistant than 12 characters for a long-lived public reference.
- Version only — rejected because trunk can move without a version bump.

### D6 — Use generated-output validation as the regression oracle

**Decision**: Add `scripts/ci/validate-docs-build-identity.mjs`, which inspects generated `index.html` and `quickstart.html` for the exact expected identity and rejects wrong-track identity. Run it in PR CI for the local fallback and in `docs.yml` for each published track.

**Rationale**: The bug is a rendered-output absence. A static source-pattern test would be weaker; the generated HTML oracle proves that workflow metadata, config normalization, theme rendering, and VitePress output composition work together. It uses Node stdlib only, so it can run before dependencies are installed in either docs checkout.

**Alternatives considered**:

- Manual visual inspection only — rejected because the regression would return silently.
- Workflow-only grep — rejected because a versioned script is easier to reuse locally and in both CI workflows.
- Unit-testing only the formatting helper — useful but insufficient because it would not prove the identity reaches generated pages.

### D7 — Patch legacy production checkouts before build only when native rendering is absent

**Decision**: Add an idempotent compatibility patch for production tags that predate the native footer implementation. Before dependencies are installed or VitePress runs, the workflow applies the same narrow docs-theme/config changes to the disposable `prod-src` checkout, copying only the new helper/layout files from the current development checkout and making targeted edits to the legacy config/theme files. When a production tag already contains the native implementation, the patch is byte-for-byte idempotent.

**Rationale**: The currently published production source is an immutable release tag whose checkout cannot contain this bugfix, but the owner chose to make the current production track versioned immediately rather than waiting for the next release. Patching the temporary build checkout is hydration-safe because VitePress compiles consistent HTML, serialized state, and client JavaScript. It is narrower than copying the whole current docs-site configuration over the release checkout: Markdown content and the release-era navigation/configuration remain owned by the tag, while the patch adds only the footer identity rendering needed by this bugfix.

**Evidence**: `git show v1.1.0:docs-site/.vitepress/config.ts` has the unversioned footer, while `docs.yml` builds production directly from that tag checkout. Static post-build HTML editing would risk Vue hydration inconsistency; runtime DOM injection was already rejected. A main push after merging this bugfix would otherwise fail production output validation until the next application release.

**Alternatives considered**:

- Conditional validation that exempts legacy production output — rejected by the owner because current production documentation would remain unversioned.
- Failing docs deployment until the next release — rejected because it makes merging the bugfix break the docs publishing workflow and also blocks development documentation updates.
- Copying the complete current docs-site source over the production tag checkout — rejected because it can introduce navigation/configuration drift; the compatibility patch is limited to footer rendering files/anchors.
- Static post-build HTML editing or runtime DOM injection — rejected because generated hydration state and client rendering would not consistently represent the inserted footer.

## Open questions

None. All implementation facts needed for planning are resolved.
