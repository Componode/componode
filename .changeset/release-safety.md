---
"componode": minor
---

Release publication safety and prebuilt-image deployment (spec
`110-release-safety`, ADR-140):

- Release publication now builds native amd64 and arm64 candidates before
  approval, smoke-tests the exact final multi-platform image digest, creates
  the protected release tag only after that smoke test, and then publishes
  versioned image references, provenance, the amd64 image tarball, and the
  GitHub Release for the same immutable artifact set.
- Release preparation now validates exact-`componode` changesets, rejects
  unchanged or lower computed versions, and uses latest-per-check evidence for
  the exact version-commit SHA before opening the version PR.
- Self-hosted Compose deployments can set `COMPOSE_APP_IMAGE` to a versioned
  or digest-pinned GHCR image and run without rebuilding the local checkout;
  the smoke-test workflow can exercise that exact external image through
  `SMOKE_IMAGE`.
- The Import Agent now reports the root product version as `agentVersion`, so
  agent/hub version compatibility evidence matches the released product
  version.
