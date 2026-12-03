# Contract: Documentation build identity

**Feature**: `090-bugfix-docs-version-footer`
**Date**: 2026-12-03

This contract defines the externally visible documentation-footer behavior and the publishing validation behavior. Implementation must conform to it or update it in the same change.

## 1. Public footer identity

### Production track

When production documentation is built for application version `X.Y.Z` from release tag `vX.Y.Z`, the generated landing page and standard documentation pages must contain:

```text
Production documentation • Componode vX.Y.Z • source vX.Y.Z
```

Example for the current release shape:

```text
Production documentation • Componode v1.1.0 • source v1.1.0
```

### Development track

When development documentation is built from `main` at abbreviated revision `<sha12>` with declared application version `X.Y.Z`, the generated landing page and standard documentation pages must contain:

```text
Development documentation • declared app vX.Y.Z • source main@<sha12>
```

Example shape:

```text
Development documentation • declared app v1.1.0 • source main@d09552cb8741
```

### Local track

When no complete publishing identity is supplied, the generated landing page and standard documentation pages must contain:

```text
Local documentation build
```

The local fallback must not use the words `Production documentation` or `Development documentation` as its build identity.

## 2. Placement contract

- The identity appears in the global VitePress footer where that footer is visible (including the landing page).
- The identity appears inside the standard documentation footer through the supported `doc-footer-before` slot on documentation pages.
- Rendering uses normal escaped text interpolation for the documentation-footer slot; it must not rely on runtime DOM mutation.
- Links are optional and not required by this contract.

## 3. Metadata inputs

The publishing build supplies these public, non-secret inputs:

| Input | Production example | Development example |
|-------|--------------------|---------------------|
| `VITE_DOCS_TRACK` | `production` | `development` |
| `VITE_DOCS_VERSION` | `1.1.0` | `1.1.0` |
| `VITE_DOCS_SOURCE` | `v1.1.0` | `main@d09552cb8741` |

Inputs are build metadata only. They must not include credentials, tokens, private workflow values, or arbitrary HTML.

## 4. Workflow validation contract

### Production

Before deployment, the docs workflow must:

1. Read the production checkout's root application version.
2. Require it to match `^[0-9]+\.[0-9]+\.[0-9]+$`.
3. Compare `v${version}` exactly with the resolved production tag.
4. Fail before deployment on mismatch or malformed metadata.
5. Validate the generated production output contains the production footer identity on the landing page and `quickstart` documentation page.

### Development

Before deployment, the docs workflow must:

1. Read the development checkout's root application version.
2. Require it to match `^[0-9]+\.[0-9]+\.[0-9]+$`.
3. Read the development checkout's full commit from that checkout itself.
4. Require the full commit to be 40 lowercase hexadecimal characters.
5. Display the first 12 characters as `main@<sha12>`.
6. Validate the generated development output contains the development footer identity on the landing page and `quickstart` documentation page.

### Local/PR static validation

The existing PR static workflow that builds the documentation site without publishing metadata must validate that generated output contains the local fallback identity.

## 5. Legacy production-source transition

Release tags that predate the native footer implementation cannot render through `doc-footer-before`. For those sources only, the publishing workflow may apply a deterministic, idempotent compatibility patch to the disposable production checkout before dependency installation and static generation. The patch:

- copies only the footer-identity helper and layout implementation from the current development checkout;
- makes targeted, fail-closed edits to the release checkout's VitePress config, theme registration, and stylesheet;
- does not alter tracked source files, Markdown documentation content, release tags, or runtime DOM after deployment;
- is byte-for-byte idempotent and is a no-op in effect when native rendering is already present.

Because VitePress builds after the patch, generated HTML, serialized state, and client JavaScript remain consistent. The final generated output must satisfy the same public footer identity and generated-output validation contract.

## 6. Failure behavior

- Production version/tag mismatch: fail the workflow before artifact upload/deployment.
- Malformed production or development metadata: fail before artifact upload/deployment.
- Missing expected identity in generated output: fail the relevant validation step.
- Missing metadata in a local build: not a failure; render `Local documentation build`.

## 7. Non-goals

- No application runtime version endpoint or UI change.
- No change to the dual-track source model.
- No versioning of individual Markdown pages.
- No runtime client-side fetch for version metadata.
- No display of workflow run IDs, deployment IDs, actor names, or secrets.
