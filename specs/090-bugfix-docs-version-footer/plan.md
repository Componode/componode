# Implementation Plan: Documentation version footer

**Branch**: `bugfix/090-docs-version-footer` | **Date**: 2026-12-03 | **Spec**: [spec.md](spec.md)

**Input**: Bugfix specification from `/specs/090-bugfix-docs-version-footer/spec.md`

## Summary

Publish track-specific documentation identity into the VitePress build and render it in the footer area. Production docs use the root application version declared by the release-tag checkout plus the immutable tag name; development docs use the root application version declared by the `main` checkout plus the exact abbreviated revision of that checkout. The docs workflow validates production tag/version consistency before deployment, applies an idempotent compatibility patch to the disposable production checkout only for legacy production tag sources that predate native rendering, and a generated-output validator proves that landing and nested documentation pages contain the expected identity in visible footer structures. Local builds fall back to an explicit local-build label.

## Technical Context

**Language/Version**: TypeScript/Vue SFC for docs-site configuration/theme; Bash YAML workflow glue; Node.js stdlib validation script

**Primary Dependencies**: VitePress 1.6.x default theme layout slots, Vite public `VITE_*` environment exposure, GitHub Actions, existing root `package.json` release version

**Storage**: N/A — static build metadata only; nothing persisted

**Testing**: Regression oracle first: `scripts/ci/validate-docs-build-identity.mjs` inspects generated `index.html` and `quickstart.html`; local manual/matrix validation in `quickstart.md`; existing static CI builds the docs site; Pages workflow validates each track before artifact composition

**Target Platform**: GitHub Actions `ubuntu-latest`, GitHub Pages static artifact, local contributor shells

**Project Type**: documentation-site publishing infrastructure bugfix

**Performance Goals**: negligible build-time overhead; no runtime JavaScript hydration requirement beyond the existing static theme

**Constraints**: no new dependencies; no secrets or workflow internals in public metadata; no runtime DOM mutation; do not use `github.sha` as the development checkout identity; do not alter the dual-track publishing model; no application runtime/API/importer changes

**Scale/Scope**: two documentation tracks, one combined Pages artifact, landing plus standard documentation pages

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Evaluation | Result |
|-----------|------------|--------|
| I. Single-Organization, Self-Hosted | Documentation-only change; no tenancy or product scope impact. | PASS |
| II. Importer-First | No importer package, contract, or runtime behavior changes. | PASS |
| III. Two-Level Taxonomy | No taxonomy or database changes. | PASS |
| IV. Environment-as-Instance | No catalog environment/lifecycle semantics affected. GitHub Environments are deployment protections only. | PASS |
| V. Factual vs. Meaning Layer | No catalog graph or importer-authored meaning changes. | PASS |
| VI. Test-First | A generated-output validation oracle is added before implementation and must fail against the current unversioned output; implementation then makes it pass. Infrastructure adaptation documented in quickstart. | PASS |
| VII. Observability | Workflow fails loudly with explicit version/source mismatch messages; generated output validation is part of publishing. | PASS |
| Documentation rules | `docs/branching-and-releasing.md` documents the visible track identity in the same change; generated docs checks rerun. | PASS |
| Dependency/supply-chain rules | No new package dependencies or actions. Existing SHA-pinned actions unchanged. | PASS |
| Security rules | Metadata is public, non-secret version/source identity. Vue interpolation escapes text. Production metadata is format-validated. | PASS |
| ADR fidelity | ADR-134 already ratifies the dual-track artifact model. The owner-approved legacy production compatibility patch is a narrow transition exception and is recorded as ADR-134 Amendment 1 in the same change; the immutable tag remains the production documentation content source. | PASS |

No violations requiring justification.

## Project Structure

### Documentation (this feature)

```text
specs/090-bugfix-docs-version-footer/
├── plan.md              # This file
├── research.md          # Phase 0 output
├── data-model.md        # Phase 1 output
├── quickstart.md        # Phase 1 validation guide
├── contracts/
│   └── docs-build-identity.md
└── tasks.md             # Phase 2 output (/speckit-tasks)
```

### Source Code (repository root)

```text
.github/workflows/
├── ci.yml                        # validate local-build identity after the existing PR docs build
└── docs.yml                      # compute/pass/validate production and development identity

docs-site/.vitepress/
├── config.ts                     # read metadata for the global footer fallback/landing pages
├── docs-build.ts                 # pure formatting/normalization helper
└── theme/
    ├── index.ts                  # register custom Layout
    ├── Layout.vue                # render identity in doc-footer-before slot
    └── custom.css                # subtle identity styling

scripts/ci/
├── validate-docs-build-identity.mjs  # generated-output regression oracle
└── patch-legacy-docs-build-identity.mjs  # idempotent legacy production checkout patch

docs/
└── branching-and-releasing.md    # document track identity behavior

researches/adrs/
└── ADR-134-trunk-based-branching-and-tag-releases.md  # Amendment 1 for the narrow legacy-production transition exception
```

**Structure Decision**: Documentation publishing infrastructure only. No `packages/**` application source is modified. The regression oracle lives with existing CI validation scripts, while rendering stays inside the existing VitePress custom theme rather than using runtime DOM injection.

## Phase 0 research summary

See [research.md](research.md). There are no unresolved `NEEDS CLARIFICATION` items. Key verified facts:

- VitePress configuration is evaluated at build time and can read process environment variables.
- Vite exposes shell environment variables with the `VITE_` prefix to client/SSR code through `import.meta.env`.
- The default theme supports a `doc-footer-before` layout slot for documentation pages; the global footer alone is hidden when the sidebar is visible.
- The docs workflow checks out production and development sources independently, so metadata must be computed per checkout rather than from the workflow trigger ref.

## Phase 1 design artifacts

- [data-model.md](data-model.md) — build identity fields, validation rules, and state variants
- [contracts/docs-build-identity.md](contracts/docs-build-identity.md) — externally visible footer and workflow validation contract
- [quickstart.md](quickstart.md) — failing-oracle-first validation scenarios for local, production-shaped, development-shaped, and mismatch cases

## Post-design Constitution Check

The design remains within the gates above. Test-first is satisfied through an independent generated-output oracle rather than application unit tests because no application package changes. No constitution violations require justification.
