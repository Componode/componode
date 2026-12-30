---
"componode": minor
---

OpenShift importer batch and Hub target registry generalisation, plus a
supply-chain and runtime security hardening pass:

- The OpenShift importer gains private-registry SBOM credentials, declared
  edges, Route certificate tracking, observed topology, platform objects,
  storage placement, Hub-managed and Agent-local targets, and the mandatory
  target policy (specs 103-107).
- Target management generalises into the kind-driven Hub target registry
  with the canonical `/api/v1/hub-targets` API and one schema-driven admin
  UI (spec 107, ADR-139).
- Security hardening: vulnerable vite/semver dev-tooling overrides
  (spec 108), Node.js base images patched against CVE-2026-143945 and the
  December security batches with Dependabot coverage, cadence and triage
  hardening (spec 109), minimatch DoS override, and a settings-cache race
  fix that could 500 authenticated requests during concurrent settings
  updates.
