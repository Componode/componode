### ADR-140 — Release publication gates

> **Status:** Ratified
> **Supersedes**: none
> **Amends**: ADR-134

**Context**: ADR-134 requires refusal to release on red gates, but only
`release.yml` enforces it, on the commit before the version bump. Both v1.2.0
and v1.3.0 were tagged before CI on the released commit had finished. Release
detection compares only the declared version with the tags, so any merged
version change, or any later commit made before the tag exists, counts as a
pending release. The v1.3.0 release also produced a version PR with an
unchanged version, because its changesets named only `@componode/*` packages.
Measurements: `researches/ci-path-aware-and-speed_research.md`.

**Decision**:

1. **Publish only verified commits.** Inside `release-publish.yml`, before the
   `production` approval request, a job waits for `check`, `e2e` and both
   CodeQL analyses on the exact SHA to succeed. A failure stops the run. There
   is no override. The manual repair run and `release/X.Y` pass the same gate.
2. **Publish only the version-bump commit.** The commit that changed the
   product version is the only one publishable. A guard inside `check` allows
   only the release-preparation App's `chore/version-v*` PR to change it.
3. **Order of publication.** Build the image, smoke-test it, then create the
   tag, push, attest and create the GitHub Release.
4. **The smoke test is the image check.** No CI-built image is promoted; E2E
   keeps testing its own build of the same code.
5. **One product version.** Every changeset names `componode`, checked on PRs.
   Release preparation rejects a computed version that is not higher than the
   current one. Sub-package versions are no longer bumped. The agent reports
   the product version as `agentVersion` (informational under ADR-116; the
   handshake compares protocol and importer versions).
6. **Failures on `main` are fixed at the cause**, with no added test retries.
   The publish gate does not wait for those fixes.
7. **Agents keep full access, limited by written rules** in `AGENTS.md`. One
   version-PR merge, deployment approval, tag or release run that an agent
   performs without being asked moves agents to a token that cannot do these.
8. **Rollback is manual and documented** in `docs/release.md`. Tags stay
   immutable; a fix ships as a new patch version.
9. The publish job also builds arm64 on a native runner, drops the unused host
   build, and labels the image tarball as amd64.

**Consequences**: a red or flaky `main` blocks publication until it is fixed
or the failed jobs pass on rerun. A release waits for CI on the bump commit.
Hand-edited versions stop working, including on patch lines. The design
assumes one human maintainer; revisit approvals when a second one joins.

**Amendments to earlier ADRs**: ADR-134 decisions 10 and 11 gain the
verification job, the version-bump-commit condition and the publication order.
Decision 8 (no tag before approval) is unchanged.

**Rationale**: when goals conflict, never publishing unverified code ranks
above faster feedback, which ranks above fewer runner minutes. A blocked
release is recoverable; a published one is not.

**Alternatives considered**:

- **Gate with a maintainer override**: rejected; it restores the path the gate
  closes.
- **Delay the gate until `main` is stable**: rejected for the same ranking.
- **Promote one CI-built image**: deferred; it needs registry permissions in CI.
- **Freeze `main` during a release**: unnecessary once only the bump commit is
  publishable.
- **Restricted agent token now**: deferred until the written rules prove
  insufficient.

**Implementation note (spec 110-release-safety):** the publication order is
implemented with native per-architecture candidate images built after exact-SHA
verification and before the single `production`-scoped publish job. Those
candidates are pushed to GHCR **by digest only**: they receive no mutable
version or `latest` image tag and are not release evidence. The approved
publish job composes the final multi-platform manifest from those exact
digests under a non-release staging reference, smoke-tests the exact final image
digest, creates the protected git tag as the first post-smoke mutation,
publishes the version/`latest` image references for that same digest, and then
creates the provenance attestation and GitHub Release. The publication job
runs smoke/repair automation from the current workflow run while reading the
product version and release notes from a nested exact-release-commit checkout,
so manual repair of older tags uses the supported exact-image contract rather
than obsolete historical automation. This preserves decision 8 — no tag before
approval — while avoiding one production approval per architecture lane.

**Implementation note (spec 111-quick-wins-green-main):** decision 6's
trunk-reliability work is evidenced in
`specs/111-quick-wins-green-main/failure-dispositions.md`. Two researched
failure categories were already fixed by merged commits, one infrastructure
cause is fixed by explicitly pulling the PostgreSQL Testcontainers image
before backend integration lanes, and three non-reproducing intermittent
categories are explicitly monitored rather than hidden behind retries. Test
retry counts remain unchanged.
