# ADR-137 — TLS certificate tracking in the Web/API importers

> **Status:** Ratified (2026-12-17)
> **Spec:** `specs/096-tls-certificate-tracking`
> **Amends:** ADR-126, ADR-133, ADR-112 (dashboard attention contract)
> **Amended by:** ADR-137 Amendment 1 (provider-declared certificates, spec 100); ADR-138 Amendment 5

## Context

The `web-url` and `api-url` importers (ADR-126) probe endpoints but ignore the
TLS certificate. Operators want certificate inventory and change detection
without a separate importer. The catalog has no alert/notification backend
(delivery is deferred, gap G15); the dashboard "Needs attention" queue is the
existing surface for items that require human action. Attention items are
derived queries with no acknowledgement state.

## Decision

1. **Part of the existing importers.** No new importer. Each configured
   instance gains `trackTlsCertificate` (default on for `https://`, ignored
   for `http://`), identical in `web-url` and `api-url`. The field is additive
   and defaulted; no scope migration.
2. **Certificate Component.** One `CERTIFICATE` Component per tracked
   ComponentInstance, keyed from the stable `instanceKey`. Rotations update it
   in place. The endpoint Component `DEPENDS_ON` it through ADR-133
   `relationships`. Its status is health-neutral for ADR-112 rollups; the URL
   Check owns availability.
3. **Capture.** A core helper (beside `monitoring/probe.ts`) performs the TLS
   handshake with verification disabled for that handshake only, parses the
   leaf with Node's `X509Certificate`, and records `trusted` and
   `authorizationError`. The URL-safety guard applies. Importers stay pull-only
   and never touch the database. Stored: leaf in full; issuer subject and
   fingerprint only for the rest of the chain.
4. **Change detection in core.** Core's upsert for `CERTIFICATE` Components
   compares the stored and reported SHA-256 leaf fingerprint. Equal: no write.
   Different: update `details`, stamp `changedAt`, keep a `previous` summary,
   and write an audit record classified `RENEWED`, `ISSUER_CHANGED`,
   `IDENTITY_CHANGED` or `TLS_REMOVED`. First sighting is a silent baseline;
   transient handshake failures leave the record untouched.
5. **Needs attention.** New attention kind `CERTIFICATE_CHANGED` shows while
   `changedAt > acknowledgedAt`. A permitted user acknowledges it (audit
   record); a later change re-raises it. No external delivery.
6. **Edge gate default.** ADR-133 gates declared edges on a manifest
   `declaredEdgesConfigKey` plus a stored `scope[key] === true`. Existing
   Web/API scopes lack the key, so the manifest gains an optional
   `declaredEdgesDefault: true`: the gate is open unless the scope sets the
   key to `false`. Other importers are unchanged.
7. **Acknowledge verb.** `POST /components/{id}/certificate/acknowledge`
   (`component:update`) sets `details.acknowledgedAt` and writes an audit
   record; certificate `details` are otherwise importer-owned.
8. **Out of scope.** Expiry-threshold entries, notification delivery, full
   chain storage.

## Consequences

- `AttentionItem.kind` and `docs/openapi.yaml` gain `CERTIFICATE_CHANGED` and
  an acknowledge endpoint (ADR-104).
- Certificate state lives in `components.details`; history is the audit log.
- Importer manifest `version` bump (2.0.0 -> 2.1.0) is deliberately deferred
  and consolidated later with other features.

## Amendments to earlier ADRs

- **ADR-126** — instance config gains `trackTlsCertificate`; importer yields
  additional `CERTIFICATE` assets alongside profile assets.
- **ADR-133** — Web/API importers declare `DEPENDS_ON` edges under a new manifest `declaredEdgesDefault` (item 6).
- **ADR-112** — dashboard attention contract gains `CERTIFICATE_CHANGED`;
  certificate Components are neutral inputs to health.

## Alternatives considered

- Separate TLS importer — rejected: duplicates endpoint config and Source identity.
- Fingerprint-keyed Components — rejected: every renewal would retire/create assets.
- Alert/notification delivery — rejected: no backend exists (G15).
- Typed `certificate_observations` table — rejected: nothing queries history.

---

## Amendment 1 — Provider-declared certificates (2026-12-18, spec 100)

Spec 100 makes `importer-openshift` the first provider whose certificate
evidence is a **declaration** rather than a live handshake: the public
certificate in an OpenShift Route's `tls.certificate`. This amendment extends
the shared model without changing Web/API behaviour.

1. **Declared evidence, parsed offline.** Core gains
   `summarizeDeclaredCertificate(pem)`: first `CERTIFICATE` block is the leaf,
   later blocks are the issuer chain (subject + fingerprint only,
   de-duplicated), input capped at 64 KiB, fixed error codes `CERT_UNREADABLE` /
   `CERT_TOO_LARGE`. No connection is made; only `CERTIFICATE` blocks are ever
   parsed.
2. **Trust may be unassessed.** `CertificateSummary.trusted` becomes
   `boolean | null`; `null` carries `authorizationError: "NOT_ASSESSED"` and the
   UI renders "Trust not assessed". Web/API values are unchanged.
3. **New observation and classification.** Observation state `NOT_DECLARED`
   (the provider's resource no longer declares a certificate) yields the new
   classification `CERTIFICATE_NOT_DECLARED` ("Certificate no longer declared"),
   distinct from `TLS_REMOVED` (the endpoint stopped serving TLS). It reuses the
   record, history, `CERTIFICATE_CHANGED` Needs-attention item and acknowledge
   verb unchanged; `tlsAbsent` is reused as "no certificate currently
   observed/declared".
4. **Report-only assets.** `DiscoveredAsset.reportOnly` (optional boolean,
   CERTIFICATE category only) marks an asset that only reports an observation.
   With no stored Certificate Component and nothing to baseline (not declared,
   or unreadable), the core creates nothing and counts nothing; with a stored
   Component the observation is merged like any other. This keeps Routes that
   never declared a certificate out of the catalog while still detecting the
   moment one stops declaring it, statelessly.
5. **Unchanged.** Capture helper and SSRF guard for Web/API, fingerprint
   comparison, first-sighting baseline, acknowledge endpoint, attention kind,
   and the out-of-scope items (expiry thresholds, notifications, full chain).

**Amends**: ADR-137 decision items 3 (capture), 4 (change detection) and the
out-of-scope list; **refines** ADR-133 for the OpenShift carrier (see ADR-138
Amendment 5).
