# Data Model: Documentation build identity

**Feature**: `090-bugfix-docs-version-footer`
**Date**: 2026-12-03

This bugfix introduces no database tables, application entities, API payloads, or persisted state. Its model is the static documentation build identity passed through the publishing build and rendered into generated HTML.

## Entity: DocsBuildIdentity

**Represents**: the public provenance of one documentation build.

### Fields

| Field | Production value | Development value | Local value | Validation |
|-------|------------------|-------------------|-------------|------------|
| `track` | `production` | `development` | absent/`local` | Lowercase controlled value when present |
| `appVersion` | `prod-src/package.json` version | `dev-src/package.json` version | absent | Strict stable semver `X.Y.Z` when present |
| `source` | resolved immutable tag, `vX.Y.Z` | `main@<sha12>` | absent | Production: strict tag; development: `main@` + 12 lowercase hex chars |
| `displayLabel` | derived | derived | derived | Plain text, escaped by normal Vue rendering |

### Derived display labels

| Track | Label |
|-------|-------|
| Production | `Production documentation • Componode v{appVersion} • source {source}` |
| Development | `Development documentation • declared app v{appVersion} • source {source}` |
| Local fallback | `Local documentation build` |

The labels intentionally contain no credentials, workflow run IDs, deployment IDs, or environment secrets.

## Invariants

1. **Independent provenance**: production and development builds each derive identity from their own checkout; neither uses the workflow trigger ref as a substitute.
2. **Release consistency**: for production, `source === "v" + appVersion`. A mismatch invalidates the build before deployment.
3. **Stable versions only**: published `appVersion` values match `^[0-9]+\.[0-9]+\.[0-9]+$`.
4. **Development revision provenance**: the displayed `<sha12>` is the first 12 characters of the full `dev-src` checkout commit. The full commit must be 40 lowercase hexadecimal characters before abbreviation.
5. **Honest fallback**: if publication metadata is absent or incomplete outside the publishing workflow, the build identity degrades to `Local documentation build` rather than pretending to be either public track.
6. **Non-secret public metadata**: identity may be embedded in public static HTML because versions, tags, and commit references are already public repository facts.

## State variants

```text
production-valid
  track=production, appVersion X.Y.Z, source vX.Y.Z
  → render production label

production-invalid
  malformed version/source or source != v+appVersion
  → fail before deployment; render nothing

development-valid
  track=development, appVersion X.Y.Z, source main@sha12
  → render development label

local-unversioned
  metadata absent/incomplete
  → render local fallback
```

## Relationships

- `production source` refers to the same immutable release tag that ADR-134 defines as part of the release artifact set.
- `development source` refers to the exact `main` checkout used for the development docs build, not necessarily the workflow event commit.
- No relationship exists to catalog `ComponentInstance` environments; these are documentation publishing tracks only.
