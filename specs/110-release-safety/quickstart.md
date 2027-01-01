# Quickstart: Release Safety Validation

**Spec**: [spec.md](spec.md)
**Contracts**: [contracts/release-automation.md](contracts/release-automation.md)

This guide is the local validation runbook for the implementation. Release
workflows are not fully exercised by ordinary pull-request CI, so validation is
split into deterministic local tests, structural workflow validation, and
explicitly documented maintainer-supervised real-run checks.

## Prerequisites

```bash
pnpm install --frozen-lockfile
```

Docker is required only for the optional local smoke-test check.

## 1. Run the release automation unit tests

```bash
pnpm test:ci-scripts
```

Expected coverage:

- missing/pending release evidence waits and is not success
- failed/cancelled release evidence stops evaluation
- the latest same-name check run wins
- unauthorized product-version edits fail
- dependency-only/no-version changes pass
- authorized `componode-release-prep[bot]` version PRs pass
- merged version-commit push fixtures do not false-fail
- later non-version commits are not publishable
- product-named changesets pass and sub-package-only/mixed changesets fail
- unchanged or lower computed versions fail
- valid computed versions do not mutate sub-package release files
- an executable changeset-version fixture changes only the root product version
- manual-repair automation comes from the current run while exact release
  content comes from the tag commit
- simulated candidate-build or smoke failure cannot reach tag/image release
  mutations

## 2. Run the static workflow validators

```bash
node scripts/ci/validate-release-safety-config.mjs
node scripts/ci/validate-ci-speed-config.mjs
scripts/validate-trunk-release-config.sh
```

Expected outcome: all validators pass. The release validator must prove:

- exact-SHA verification happens before the production environment job
- arm64 uses a native `ubuntu-24.04-arm` lane
- QEMU and unused host build steps are absent
- the final manifest comes from per-architecture digests
- smoke testing occurs before tag creation
- the tarball name carries the `amd64` label
- actions are SHA-pinned and permissions remain explicit

## 3. Exercise smoke-test image selection without a release

Build or select any local image reference, then run:

```bash
SMOKE_IMAGE=<image-reference> scripts/smoke-test.sh
```

Expected outcome:

- Compose does not build a replacement image
- the script pulls/uses the supplied image reference
- health, frontend, login, and protected-route assertions pass

When `SMOKE_IMAGE` is unset, `scripts/smoke-test.sh` retains the existing local
build behavior.

## 4. Exercise agent version reporting

```bash
pnpm --filter @componode/agent test
```

The agent session test must assert that the hello frame's informational
`agentVersion` equals the root `package.json` product version, not
`packages/agent/package.json`. The package test script builds first and the
built-artifact test imports `dist/client.js` to prove the compiled artifact
exports that same product version.

## 5. Verify changed-package checks before PR

Use the intelligent verification required by `AGENTS.md`: run lint, typecheck,
tests, and build for every package whose source changed, plus the root build.
At minimum this feature is expected to require:

```bash
pnpm --filter @componode/agent lint
pnpm --filter @componode/agent typecheck
pnpm --filter @componode/agent test
pnpm --filter @componode/agent build
pnpm build
```

Also run all documentation consistency checks because cheap generated-docs
checks are part of the standard gate:

```bash
pnpm --filter @componode/backend docs:api:check
pnpm --filter @componode/backend docs:importers:check
pnpm --filter @componode/backend docs:schema:check
pnpm --filter @componode/backend docs:sidebar:check
pnpm --filter @componode/backend docs:oracle:check
```

## 6. Evidence to include in the PR

The PR body must state:

- the initial failing output of the new structural release validator before
  the workflow was changed
- before/after timing evidence for the release-image build path where locally
  or CI-observable, with unavailable real-release timings explicitly marked as
  not yet measured
- which behavior was verified only structurally because release/publish/tag
  workflows are not exercised by PR CI
- that a real release run remains maintainer-supervised

## 7. Maintainer-supervised real-run validation

After merge, the first real release should confirm:

1. `Release Publish` waits for `check`, `e2e`, and both CodeQL analyses on the
   version-bump commit before requesting approval.
2. A missing check is pending rather than success.
3. The production approval is requested only after all four are green.
4. Native amd64 and arm64 lanes both produce digests.
5. Smoke test runs against the final image reference before the protected tag
   appears.
6. The immutable tag, attestation, GitHub Release, and amd64 tarball all refer
   to the same product version/commit.
7. A non-version commit landing before tag creation does not start a second
   publishable release.

These real-run observations are release evidence, not a substitute for the
local deterministic tests above.
