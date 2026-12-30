# Componode Changelog

## 1.3.0

### Minor Changes

- d282f2b: OpenShift importer batch and Hub target registry generalisation, plus a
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

## 1.2.0

### Minor Changes

- **Observed topology:** optionally collect Docker-reported placement, network attachments, and mounts as source-scoped evidence, reconciled after completed runs and exposed through read-only APIs.
- **Topology inspection:** inspect forward and reverse component observations and the supporting infrastructure of Products, with provenance and state visibility; observed facts remain distinct from curated dependency edges.
- **Mobile navigation:** fixed the drawer staying open after in-drawer navigation and restored focus to its trigger on close.
- **Documentation and delivery:** production/development docs identify their build version and source; CI validation is parallelized and sharded, with cached Docker builds.
- **Security:** pinned the transitive DOMPurify resolution to 3.5.1 to address Dependabot advisories.

## 1.1.0

### Minor Changes

- 6089208: v1.1.0 — UX baseline release: the v0 design system ported and promoted as the default dashboard experience (spec 029), remote import agents with managed credentials and ops observability, catalog bootstrap, coverage & hygiene, edge suggestions, the eighth importer (Alibaba Cloud), GitHub importer expansion, importer run aggregates, session visibility, self-service profile, team/LOB association, RFC 7807 error responses, and security hardening.

## 1.0.0

### Major Changes

- Initial v1 release of Componode, an open-source, self-hosted Digital Product Asset Management platform.

### Features

- **001-foundation**: core contracts, 24-table PostgreSQL schema, Fastify backend skeleton, auth, RBAC, observability, and empty dashboard.
- **002-importer-framework**: run service, scheduler, registry, reconciliation, cancellation, and run observability.
- **003-component-catalog**: component and instance services plus UI for the 7 v1 importers.
- **004-ux-shell**: sidebar shell, state matrix, dark-mode theming, health-and-attention dashboard, and Ctrl+K global search.
- **005-product-hierarchy**: product tree UI, typed edges, LOB/Team ownership, and audit records.
- **006-audit-settings**: audit tables, activity feed, history, and admin settings.
- **007-deployment-cicd-docs**: Docker Compose packaging, GitHub Actions CI, changeset-driven releases, and generated documentation.
