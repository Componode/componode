# Contracts: Release Automation

**Spec**: [../spec.md](../spec.md)
**Data model**: [../data-model.md](../data-model.md)

These contracts are internal repository automation interfaces. They are not
product HTTP APIs and do not require `docs/openapi.yaml` regeneration.

## Required release evidence

Required check-run names, exact and case-sensitive:

```text
check
e2e
Analyze (javascript-typescript)
Analyze (actions)
```

### `scripts/ci/wait-for-release-evidence.mjs`

CLI shape:

```bash
node scripts/ci/wait-for-release-evidence.mjs \
  --repo owner/repository \
  --sha <exact-commit-sha> \
  --timeout-minutes 60
```

Environment:

- `GH_TOKEN` or `GITHUB_TOKEN`: token with permission to read check runs

Behavior:

- polls the commit check-runs API for the exact SHA
- selects the latest run per required check name
- exits `0` only when every required conclusion is `success`
- exits nonzero immediately when a required latest run completes as failure,
  cancellation, timeout, action-required, skipped, neutral, or any other
  non-success conclusion
- waits while required evidence is missing or incomplete
- exits nonzero at timeout if evidence is still incomplete
- logs check names, states, and run metadata only; never logs tokens

## Product-version guard

### `scripts/ci/validate-product-version-guard.mjs`

Workflow inputs are passed through environment variables:

| Variable | Meaning |
|---|---|
| `EVENT_NAME` | `pull_request`, `push`, or another Actions event |
| `BASE_SHA` | pull-request base SHA when applicable |
| `HEAD_SHA` | pull-request head SHA or pushed SHA |
| `PR_AUTHOR` | pull-request author login when applicable |
| `HEAD_REF` | pull-request head branch when applicable |

Exit behavior:

- `0` when the product version is unchanged
- `0` for a valid `componode-release-prep[bot]` +
  `chore/version-v{headVersion}` pull request
- `0` for push events, so the merged authorized version commit is not
  false-failed
- nonzero for any unauthorized product-version change or malformed input

The script compares only the root `package.json` `version` value. It does not
inspect dependency versions, private sub-package versions, formatting, or file
timestamps.

## Release detection

### `scripts/ci/detect-release.mjs`

The command is used by the `detect` job and writes these outputs:

| Output | Meaning |
|---|---|
| `publish` | `true` or `false` |
| `tag` | `vX.Y.Z` when determinable |
| `version` | `X.Y.Z` when determinable |
| `sha` | exact commit selected for publication/evaluation |

Manual repair input:

- requires an existing stable `vX.Y.Z` tag
- resolves the tag to its exact commit
- never creates a tag

Branch-push input:

- accepts only `main` and `release/X.Y`
- compares the root product version at the pushed commit with its first parent
- emits `publish=false` when the parent and current product versions are equal
- emits `publish=false` when the applicable tag already exists or the declared
  version equals the highest applicable tag
- fails when the declared version is lower than the highest applicable tag or
  outside the patch line
- emits `publish=true` only for the exact version-changing commit

## Release metadata validation

### `scripts/ci/validate-release-inputs.mjs`

Validates without mutating the repository:

- `.changeset/config.json` ignores `@componode/*`
- private package versioning remains enabled for the private root product
  package
- every active `.changeset/*.md` except `README.md` names exactly `componode`
- every bump is `major`, `minor`, or `patch`

This script runs in pull-request/push CI and again in release preparation
before mutation.

### `scripts/ci/validate-computed-version.mjs`

Runs after `pnpm changeset version` and before any remote mutation:

- reads `beforeVersion` from `HEAD:package.json`
- reads `afterVersion` from the working-tree `package.json`
- requires `afterVersion > beforeVersion` by numeric semver comparison
- rejects any changed `packages/*/package.json` or `packages/*/CHANGELOG.md`

## Publication workflow topology

Logical job order for a push-discovered release:

```text
detect
  -> verify-release-evidence
  -> build-candidate-image (matrix: amd64 + native arm64)
  -> publish (production approval boundary)
       compose final image manifest under a non-release staging reference
       smoke-test exact final image digest/reference
       create protected git tag
       publish version/latest image references for the same digest
       attest image provenance
       create/update GitHub Release with amd64 tarball
```

Rules:

- `verify-release-evidence` runs before the production environment job
- no production approval is requested when evidence is pending/failed
- candidate image builds use native runners and push digest-only references
- QEMU is absent from the release publication workflow
- no host `pnpm install` or host `pnpm build` exists merely to duplicate the
  Docker image build
- the final manifest is composed from the exact per-architecture candidate
  digests
- smoke test runs before every version/latest image-reference publication and
  git-tag creation path
- failed build, manifest creation, or smoke test prevents release image-reference
  publication and tag creation
- the publish job uses the current run's automation checkout for smoke-test and
  repair logic, while a nested `release-context` checkout of the exact candidate
  SHA supplies the product version and release notes; this keeps manual repair
  of older tags on the supported automation contract without changing release content
- the amd64 tarball is named `componode-{version}-image-amd64.tar.gz`

## Smoke-test image contract

### `scripts/smoke-test.sh`

Existing behavior when `SMOKE_IMAGE` is unset:

- Compose may build the local image as before

Release behavior when `SMOKE_IMAGE` is set:

- the script uses that exact image reference for the `app` service
- it pulls the reference before startup
- it starts Compose with `--no-build`
- health, frontend, login, and protected-route assertions are unchanged

The script never prints credentials. It may print the non-secret image
reference under test.
