---
title: Release process
description: Changesets, exact-SHA release gates, publication ordering, artifacts, repair, and rollback.
---

# Releasing Componode

Componode uses [changesets](https://github.com/changesets/changesets) and two
GitHub Actions workflows for versioned releases. The **Release** workflow
prepares a version pull request; the **Release Publish** workflow verifies,
builds, smoke-tests, tags, and publishes that exact release commit.

## Adding a changeset

Every user-facing change should have a changeset. Run:

```bash
pnpm changeset
```

Release-versioning changesets must name the private root product package
`componode` — not the private `@componode/*` implementation packages — and use
one of these semver impacts:

- `major` — breaking changes
- `minor` — new features
- `patch` — bug fixes or small improvements

Write a human-readable product summary. Commit the generated `.changeset/*.md`
file with the code change. Changesets are compared against `main`.

The release preparation workflow validates active changesets before versioning
and rejects sub-package-only, mixed product/sub-package, empty, or otherwise
malformed versioning input. Dependency and internal implementation changes that
do not affect the product release may omit a changeset entirely; they must not
create artificial sub-package-only product versioning metadata.

## Preparing a release

A maintainer starts **Actions → Release** manually and selects:

- `branch`: normally `main`; exceptionally a `release/X.Y` patch line
- `bump`: fallback used only when no unreleased changesets exist

The workflow:

1. Validates that the branch is `main` or `release/X.Y`.
2. Verifies required checks on the branch head are green.
3. Validates release changesets and changeset configuration.
4. Consumes unreleased changesets and derives the product version bump.
5. Rejects the run if the computed root product version is unchanged or lower,
   or if private sub-package release files were modified.
6. Creates `chore/version-vX.Y.Z` and opens a same-branch version PR through
   the `componode-release-prep` GitHub App.

The preparation workflow does not poll checks, auto-merge, merge, promote,
tag, or publish. A human merges the version PR manually with squash after its
checks pass.

Only this authorized version-preparation shape may change the root product
version in a pull request. A hand-edited product version fails the
`release-version-guard` check; ordinary dependency or metadata changes that do
not alter the product version remain mergeable. The guard intentionally does
not fail the later protected-branch push validation for the merged authorized
version commit.

## Publication gate

After the authorized version PR lands, **Release Publish** detects the exact
version-bump commit. A later non-version commit is not publishable merely
because the tag is absent; the version commit itself remains the release
candidate for that version.

Before the run may enter the `production` environment, the workflow waits for
successful evidence on the candidate's exact SHA from all four required checks:

- `check`
- `e2e`
- `Analyze (javascript-typescript)`
- `Analyze (actions)`

When several runs exist for a check name, only the latest run for that exact
SHA counts. Missing, queued, or incomplete evidence causes the gate to keep
waiting; failed, cancelled, timed-out, action-required, skipped, or neutral
evidence stops publication. There is no manual or automation override. Manual
repair runs and exceptional `release/X.Y` patch-line publication use the same
gate.

## Publishing a release

The safe publication topology is:

1. **Detect** the exact authorized version-bump commit, or validate the exact
   tag selected for a manual repair run.
2. **Verify exact-SHA evidence** outside the production approval boundary.
3. **Build candidate images** from that exact commit:
   - `linux/amd64` on the native amd64 runner
   - `linux/arm64` on the native `ubuntu-24.04-arm` runner
   - no QEMU emulation
   - each architecture pushed to GHCR by digest only, with no mutable release
     tag applied before approval
4. Request `production` approval in the single publication job.
5. Compose the final multi-platform manifest from the verified per-architecture
   digests under the internal, mutable `_release-candidate` staging tag. Verify
   both platforms on the exact final manifest digest. The staging tag is not a
   supported release reference and carries no version or `latest` meaning.
6. Smoke-test the exact final image digest/reference: application health,
   frontend serving, bootstrap-admin login, and a protected API call.
7. Only after the smoke test succeeds, use the production-scoped
   `componode-release` GitHub App to create the protected annotated `vX.Y.Z`
   tag at the approved commit. This is the first post-smoke mutation so a later
   partial publication always has an existing tag that manual repair can
   converge.
8. Apply the version image tag to that same digest. Move `latest` only when
   this is the highest stable release, and fail closed if tagging would produce
   any digest other than the smoke-tested one.
9. Attach build-provenance attestation to the final image digest.
10. Save the amd64 image tarball and create or update the GitHub Release.

If either architecture build, manifest composition, or the smoke test fails,
neither the version/`latest` image references nor the protected git tag are
created. No immutable release evidence exists before owner approval and a
successful exact-image smoke test.

## Release artifacts

Each release produces:

- An immutable protected annotated `vX.Y.Z` tag.
- A multi-platform GHCR image tagged with the version, plus `latest` only when
  it is the highest stable release. The manifest contains `linux/amd64` and
  `linux/arm64` variants built natively.
- A build-provenance attestation for the final multi-platform image digest.
- A GitHub Release with notes, `componode-X.Y.Z-image-amd64.tar.gz`, and
  `componode-X.Y.Z-image-manifest-digest.txt`. The tarball is explicitly
  amd64-only; arm64 users should pull the multi-platform GHCR image reference
  instead of using the tarball. The digest asset records the exact
  multi-platform image reference for rollback and audit lookup.
- An updated root `CHANGELOG.md` and root `package.json` product version from
  the version PR. Private sub-package versions are not part of product release
  bookkeeping.

The agent's informational `agentVersion` is the same root product version for
the source commit. Importer manifest versions remain separate protocol-lockstep
metadata.

## Manual repair

Publication steps after tag creation are designed to converge when rerun. If a
real publication fails after some artifacts exist, a maintainer can run
**Release Publish** manually with the existing tag, for example `v1.2.3`.

The repair path:

- requires an existing stable `vX.Y.Z` tag;
- resolves the tag's exact commit and product version;
- passes through the same exact-SHA evidence gate and candidate-image build;
- requires the same production approval;
- uses the current run's smoke-test and repair automation rather than whatever
  automation existed at the historical tag, while reading the product version
  and release notes from a nested checkout of the exact tag commit;
- smoke-tests the final image before downstream artifact convergence;
- refuses to continue if the existing tag points at a different commit;
- never rewrites or deletes the tag; and
- creates missing release assets or refreshes the mutable tarball and digest
  assets idempotently.

A manual repair run is real publication automation. It is not a local test mode
and must be supervised by a maintainer because it can push images, attest
provenance, and alter the GitHub Release. It cannot use repair as a loophole
to rewrite the selected immutable tag.

## Manual rollback and bad-release remediation

Release tags are immutable evidence. Rollback never edits, deletes, or recreates
a `v*` tag, image digest, provenance attestation, or the original release
commit. It restores service by moving mutable deployment references and then
ships corrections forward.

1. **Identify the bad release.** Record the bad version/tag, the GHCR image
   reference, and the symptoms that make it unsafe.
2. **Identify the prior known-good image.** Choose the prior stable version
   that operators know was healthy, without the leading `v` (for example
   `1.2.2`). Download the exact final manifest reference recorded as a release
   asset:

   ```bash
   GOOD_VERSION=1.2.2
   GOOD_IMAGE=$(gh release download "v${GOOD_VERSION}" \
     --pattern "componode-${GOOD_VERSION}-image-manifest-digest.txt" \
     --output -)
   printf '%s\n' "${GOOD_IMAGE}"
   ```

   The output must have the form
   `ghcr.io/componode/componode@sha256:<64 lowercase hex characters>`. For a
   release older than the digest asset, authenticate Docker to GHCR and derive
   the digest from the provenance attestation instead:

   ```bash
   DIGEST=$(gh attestation verify "oci://ghcr.io/componode/componode:${GOOD_VERSION}" \
     --owner Componode \
     --bundle-from-oci \
     --format json \
     --jq '.[0].verificationResult.statement.subject[0].digest.sha256')
   GOOD_IMAGE="ghcr.io/componode/componode@sha256:${DIGEST}"
   ```

   A prior version tag is a mutable convenience reference. Use it only when no
   digest evidence exists; otherwise use the exact digest reference above.
3. **Move mutable references back.** From the deployment directory containing
   `docker-compose.yml`, pull and recreate the stack with the exact known-good
   reference:

   ```bash
   COMPOSE_APP_IMAGE="${GOOD_IMAGE}" docker compose pull app
   COMPOSE_APP_IMAGE="${GOOD_IMAGE}" docker compose up -d --no-build
   ```

   Verify that the rolled-back application container reaches Compose's healthy
   state before sending traffic back to it:

   ```bash
   APP_CONTAINER=$(docker compose ps -q app)
   STATUS=starting
   for attempt in 1 2 3 4 5 6 7 8 9 10 11 12; do
     STATUS=$(docker inspect --format '{{.State.Health.Status}}' "${APP_CONTAINER}")
     [ "${STATUS}" = "healthy" ] && break
     sleep 5
   done
   if [ "${STATUS}" != "healthy" ]; then
     echo "Rollback container is ${STATUS}, not healthy" >&2
     exit 1
   fi
   ```

   Keep the same `COMPOSE_APP_IMAGE` value in the deployment environment for
   later Compose commands until a fixed release is deployed. Do not edit the
   repository's immutable git tags.

   If the bad release was the highest stable release and therefore moved the
   mutable GHCR `latest` reference, move `latest` back to the same known-good
   multi-platform digest after the deployment is healthy. Skip this when a
   newer fixed release has already moved `latest` forward or when the bad
   release never owned `latest`:

   Set `GHCR_TOKEN` to a maintainer token with `write:packages` on the
   Componode package and `GITHUB_USERNAME` to that maintainer's GitHub username,
   then run:


   ```bash
   printf '%s' "${GHCR_TOKEN}" | docker login ghcr.io \
     --username "${GITHUB_USERNAME}" --password-stdin
   docker buildx imagetools create \
     --tag ghcr.io/componode/componode:latest \
     "${GOOD_IMAGE}"
   docker buildx imagetools inspect ghcr.io/componode/componode:latest
   ```

   Confirm the inspected manifest digest is the digest in `GOOD_IMAGE`. This
   mutates only the floating `latest` convenience reference; it does not
   rewrite the versioned image tag, provenance, git tag, or release commit.
4. **Mark the bad release without deleting it.** Preserve the existing notes,
   prepend an operator warning, mark the release as a prerelease so it is not
   presented as the latest production release, and keep all assets and tag
   evidence intact:

   ```bash
   BAD_VERSION=1.2.3
   BAD_TAG="v${BAD_VERSION}"
   gh release view "${BAD_TAG}" --json body --jq .body > original-release-notes.md
   {
     printf '%s\n\n' '**DO NOT DEPLOY THIS RELEASE.** Use the rollback instructions in `docs/release.md`; remediation ships as a newer patch release.'
     cat original-release-notes.md
   } > updated-release-notes.md
   gh release edit "${BAD_TAG}" \
     --title "Componode v${BAD_VERSION} — DO NOT DEPLOY" \
     --prerelease \
     --notes-file updated-release-notes.md
   rm original-release-notes.md updated-release-notes.md
   ```

   Do not delete the GitHub Release, its assets, the image, provenance, or the
   git tag as a way of hiding the failure.
5. **Assess data migrations before restarting.** Application migrations are
   forward-only operational state. If the bad release already applied database
   migrations, restoring the older image may require operator remediation or a
   forward fix; do not manually rewrite migration history as a routine
   rollback step.
6. **Ship the fix forward.** Merge the correction with a `componode` changeset
   and publish a new patch release. If the correction cannot wait for trunk
   work, use the exceptional `release/X.Y` patch-line flow. The patch is a new
   immutable version — never a mutation of the bad release.

If users have already pulled the bad image, communicate the bad version and
known-good replacement explicitly. Moving `latest` or another mutable reference
does not affect clients that pinned or cached the bad digest.

## Edge cases

- **No changesets**: the maintainer-selected fallback `bump` creates a release
  changeset.
- **Required checks are not green during preparation**: preparation fails
  before mutation.
- **Required checks are missing during publication**: the exact-SHA gate waits
  for the workflows to report.
- **Required checks fail or are cancelled during publication**: publication
  stops before production approval.
- **Non-version merge to `main`**: publication is an explicit no-op.
- **A later non-version commit lands before tagging**: it does not become the
  release candidate merely because the tag is absent.
- **Version PR merged before the tag exists**: the Docs workflow skips the
  pre-release `main` deployment when the declared version is ahead of the
  latest production tag. Otherwise the tag-triggered docs deployment would use
  the same commit SHA as the earlier deployment, and GitHub Pages can keep
  serving the stale first artifact. The approved tag deployment publishes both
  production and development docs.
- **Patch release cannot wait for trunk work**: use the exceptional
  `release/X.Y` flow in [Branching & releasing](branching-and-releasing.md).
- **Manual tags**: never create them. The `v*` tag ruleset blocks manual tag
  creation outside the release app.

## Verification boundary

Pull-request automation validates the workflow structure and helper behavior
with repository-local tests, but it cannot safely execute real publication:
actual runs require GitHub Actions runners, GHCR writes, repository
environments, protected-tag app credentials, provenance attestation, and a
maintainer approval. The first publication after changing this automation must
therefore be a maintainer-supervised real release run. Until that run completes,
digest artifact exchange, exact-image Compose startup on the runner, registry
permissions, attestation, and GitHub Release convergence remain real-run risks
even when local validation is green.

## Versioning

Componode follows [Semantic Versioning](https://semver.org/). The version is
managed in the root `package.json`; release automation updates it through
changesets only.
