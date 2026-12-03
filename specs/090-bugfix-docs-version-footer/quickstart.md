# Quickstart Validation: Documentation version footer

**Feature**: `090-bugfix-docs-version-footer`
**Date**: 2026-12-03

This guide validates the bugfix end to end. It is intentionally written as a validation/run guide; implementation details live in `tasks.md`.

## Prerequisites

- Node/pnpm versions required by the repository root `package.json`.
- Dependencies installed with `pnpm install --frozen-lockfile`.
- A clean generated output directory is not required; `pnpm docs:build` replaces `docs-site/.vitepress/dist`.

## Scenario 0 — regression oracle fails before the fix

Purpose: prove the oracle detects the original unversioned output.

1. Create `scripts/ci/validate-docs-build-identity.mjs` before changing the docs rendering or workflow.
2. Build the current documentation without publishing metadata:

   ```bash
   pnpm docs:build
   ```

3. Run a production-shaped assertion with values that cannot exist in the old output:

   ```bash
   node scripts/ci/validate-docs-build-identity.mjs \
     --dist docs-site/.vitepress/dist \
     --track production \
     --version 1.1.0 \
     --source v1.1.0
   ```

Expected before implementation: the command fails because neither the landing page nor `quickstart.html` contains the production identity. After implementation, the same shaped build is validated in Scenario 2.

## Scenario 1 — local fallback

Purpose: prove unversioned contributor builds are honest.

```bash
pnpm docs:build
node scripts/ci/validate-docs-build-identity.mjs \
  --dist docs-site/.vitepress/dist \
  --track local
```

Expected outcome:

- validation exits 0
- generated `index.html` and `quickstart.html` contain `Local documentation build`
- neither public track identity is rendered as the build identity

## Scenario 2 — production-shaped build

Purpose: prove production metadata reaches landing and nested documentation pages.

```bash
env \
  VITE_DOCS_TRACK=production \
  VITE_DOCS_VERSION=1.1.0 \
  VITE_DOCS_SOURCE=v1.1.0 \
  pnpm docs:build

node scripts/ci/validate-docs-build-identity.mjs \
  --dist docs-site/.vitepress/dist \
  --track production \
  --version 1.1.0 \
  --source v1.1.0
```

Expected outcome:

- validation exits 0
- both sampled pages contain `Production documentation • Componode v1.1.0 • source v1.1.0`
- the development identity is absent

## Scenario 3 — legacy production-source checkout patch

Purpose: prove a production tag that predates native footer rendering can still publish correct identity through a hydration-safe, idempotent patch of the disposable build checkout.

Create a temporary source fixture containing the legacy `v1.1.0` docs-site files:

```bash
fixture=$(mktemp -d)
mkdir -p "$fixture/docs-site/.vitepress/theme"
git show v1.1.0:docs-site/.vitepress/config.ts > "$fixture/docs-site/.vitepress/config.ts"
git show v1.1.0:docs-site/.vitepress/theme/index.ts > "$fixture/docs-site/.vitepress/theme/index.ts"
git show v1.1.0:docs-site/.vitepress/theme/custom.css > "$fixture/docs-site/.vitepress/theme/custom.css"

node scripts/ci/patch-legacy-docs-build-identity.mjs --source-root "$fixture" --canonical-root .
```

Run the patch a second time and compare file checksums before/after that second run.

Expected outcome:

- first patch exits 0
- the fixture gains `docs-site/.vitepress/docs-build.ts` and `docs-site/.vitepress/theme/Layout.vue` identical to the canonical implementation
- the legacy config/theme diff is limited to the footer-identity import, metadata block, footer-message prefix, layout registration, and `.docs-build-identity` styling
- second patch exits 0 and is byte-for-byte idempotent
- the patch script fails loudly if the expected legacy anchors are absent rather than partially guessing

## Scenario 4 — development-shaped build

Purpose: prove trunk provenance reaches landing and nested documentation pages.

```bash
env \
  VITE_DOCS_TRACK=development \
  VITE_DOCS_VERSION=1.1.0 \
  VITE_DOCS_SOURCE=main@d09552cb8741 \
  DOCS_BASE=/componode/dev/ \
  DOCS_DEV=1 \
  pnpm docs:build

node scripts/ci/validate-docs-build-identity.mjs \
  --dist docs-site/.vitepress/dist \
  --track development \
  --version 1.1.0 \
  --source main@d09552cb8741
```

Expected outcome:

- validation exits 0
- both sampled pages contain `Development documentation • declared app v1.1.0 • source main@d09552cb8741`
- the production identity is absent
- the existing development banner remains present

## Scenario 5 — metadata validation rejects bad input

Purpose: prove invalid metadata fails before deployment rather than rendering as a public track.

Run the validator with intentionally inconsistent production values:

```bash
node scripts/ci/validate-docs-build-identity.mjs \
  --dist docs-site/.vitepress/dist \
  --track production \
  --version 1.1.0 \
  --source v1.0.0
```

Expected outcome: validation exits non-zero and reports the version/source mismatch before checking output.

Also verify malformed development source input exits non-zero:

```bash
node scripts/ci/validate-docs-build-identity.mjs \
  --dist docs-site/.vitepress/dist \
  --track development \
  --version 1.1.0 \
  --source main@not-a-sha
```

## Scenario 6 — workflow-level validation

Purpose: prove the real publishing path wires independent identities correctly.

In `.github/workflows/docs.yml` review or a workflow dry-run inspection, verify:

1. The production metadata is read from `prod-src/package.json` and compared to the resolved tag.
2. The development metadata is read from `dev-src/package.json` and `git -C dev-src rev-parse HEAD`.
3. `github.sha` is not used as the development source.
4. The idempotent production legacy checkout patch runs before production dependency installation/build.
5. Production output validation runs before artifact composition/deployment.
6. Development output validation runs before artifact composition/deployment.

Expected CI behavior after merge:

- PR static validation builds the docs site and validates the local fallback.
- A `main` push or tag-triggered docs run validates each generated track with its own identity before composing the combined Pages artifact.
- Any intentional production version/tag mismatch fails before deployment.

## Documentation review

Open `docs/branching-and-releasing.md` and verify the Documentation tracks section explains that production and development footers carry version/source identity.
