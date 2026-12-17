# Research: TLS certificate tracking

## R1 — Capturing the certificate
- **Decision**: `tls.connect({host, port, servername, rejectUnauthorized:false, ALPNProtocols:[]})`, read `socket.getPeerX509Certificate()` / `getPeerCertificate(true)`, destroy the socket. `socket.authorized`/`authorizationError` supply `trusted`/reason. Timeout reuses the 15 s `ENDPOINT_PROBE_TIMEOUT_MS`, composed with the run `AbortSignal`.
- **Rationale**: built-ins only; verification off for this handshake alone while `probeEndpoint` keeps default verification. Works on Hub and Agent.
- **Alternatives**: fetch + undici dispatcher (does not expose the peer cert); openssl subprocess (platform dependency); third-party x509 libs (new supply-chain surface).

## R2 — SSRF guard
- **Decision**: call `urlSafetyError(url)` before connecting and reject non-`https:` URLs; config-time `assertCollectionUrlSafety` already validates instance URLs. Redirects are not followed (a TLS handshake has none): the configured instance host is the tracked one.

## R3 — Where change detection lives
- **Decision**: in `processAsset` (`import-run-service.ts`), branch on `asset.resourceType === "tls:certificate"` before the generic `details` overwrite. Reads stored `details`, compares `fingerprintSha256`.
  - equal → skip the `components` update entirely (no `updatedAt`/`lastSeenAt`... see R5) and write no `entity_changes`.
  - differs → merge, `changedAt = now`, `previous` summary, `entity_changes` action `certificate.changed` with `{classification, before, after}`.
  - no stored cert → baseline, no change record.
  - observation `UNAVAILABLE` → leave details untouched.
  - observation `TLS_ABSENT` with stored cert → `TLS_REMOVED`.
- **Rationale**: importers cannot read the DB (ADR-056/057); core already owns upsert.

## R4 — Edge opt-in gate
- **Finding**: ADR-133 gate is `manifest.declaredEdgesConfigKey` AND raw `config.scope[key] === true`. Stored web/api scopes lack any such key and `collectionScopeSchema` is `.strict()`.
- **Decision**: add optional manifest field `declaredEdgesDefault: boolean`; gate becomes `scope[key] === true || (declaredEdgesDefault && scope[key] !== false)`. Web/API manifests set `declaredEdgesConfigKey: "importDeclaredEdges"` + `declaredEdgesDefault: true`; the scope schema accepts an optional boolean `importDeclaredEdges` (users can opt out). Existing importers unchanged. Ratified as part of ADR-137 (amends ADR-133).
- **Alternatives**: separate hard-wired path (bypasses suppression/provenance); mandatory new scope key (needs migration).

## R5 — "No write when unchanged"
- **Decision**: for an unchanged certificate, skip the `components` UPDATE. `lastSeenAt`/`lastSeenInRunId` drive reconciliation of "not reported" — keep them current via the existing source-membership upsert (`source_component_memberships.lastSeenRunId`), which is a membership row, not the Component record. Component `updatedAt` and `details` stay untouched. Verify in tests that `components` row is byte-identical.
- **Open check for implement**: confirm `reconcileRetiredComponents` relies on memberships/`yieldedComponentIds`, not `components.lastSeenInRunId`.

## R6 — Component shape
- **Decision**: category `CERTIFICATE`, provider = the importer's provider (`WEB_URL`/`API_URL`), `resourceType: "tls:certificate"`, `externalId: "<instanceKey>:tls"`, name `"<profile name> — <environment> certificate"`, `instances: []`. Slug via existing generator.
- **Note**: zero `ComponentInstance` rows is valid (`instances` array may be empty); verify listing/detail pages render it.

## R7 — Classification
- Compare previous vs new on subject, SANs (sorted set), issuer: `TLS_REMOVED` (no cert) > `IDENTITY_CHANGED` (subject or SAN set differs) > `ISSUER_CHANGED` (issuer DN differs) > `RENEWED` (otherwise). Pure function, unit-tested.

## R8 — Needs-attention derivation
- **Decision**: new query in `dashboard-service`: ACTIVE `CERTIFICATE` Components where `details->>'changedAt'` is set and (`acknowledgedAt` is null or `< changedAt`), limited by `ATTENTION_LIMIT`. Kysely JSON operators with bound parameters only (ADR-084). `kind: "CERTIFICATE_CHANGED"`, label `"<endpoint> certificate changed"`, detail `"<classification> · <relative time>"`, href to the Component, `at = changedAt`. Counts as warning tone (frontend default).

## R9 — Acknowledge
- **Decision**: `POST /api/v1/components/{id}/certificate/acknowledge`, `requireRole("component:update")`, 404 if not a CERTIFICATE Component, 409-free idempotent (re-ack no-op). Sets `details.acknowledgedAt = now`; writes `entity_changes` action `certificate.acknowledged`.
- **Alternative**: PATCH Component details — rejected (details is importer-owned; dedicated verb is auditable and contract-testable).

## R10 — Frontend
- Attention rows are links (`attention-list.tsx`); the acknowledge control lives on Component detail (Certificate panel) which the row links to. Importer form: checkbox in the web/api profile instance builder, default checked for https URLs.

## R11 — Versioning
- Minor changeset for `@componode/core`, `importer-web-url`, `importer-api-url`, backend, frontend. Manifest `version` fields stay `2.0.0` (deferred consolidation).
