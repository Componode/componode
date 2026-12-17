# Feature Specification: OpenShift Route TLS Certificate Tracking

**Feature Branch**: `100-openshift-route-tls-certificates`

**Created**: 2026-12-18

**Status**: Shipped

**Input**: User description: "OpenShift Route TLS certificate tracking: extend importer-openshift (ADR-138 follow-up, ADR-137 model from spec 096) so that, behind a per-config opt-in, each Route that carries its own TLS certificate is recorded as a CERTIFICATE Component with the same stored fields, change detection, first-sighting silent baseline, Needs-attention item and acknowledge flow as the Web/API importers, and the Route Component depends on its certificate. The certificate is read only from the Route's declared public certificate in the Route resource itself — never the private key, never Secrets, and no live network handshake from the importer — and Routes that rely on the router's default certificate or on passthrough termination are reported honestly as having no tracked certificate rather than guessed. Fail-closed and degrading like specs 098/099."

## Clarifications

### Session 2026-12-18

- Q: When a Route that previously declared its own certificate no longer does (it falls back to the router's default certificate), how should the change be classified and surfaced? → A: A new classification, "Certificate no longer declared", reusing the existing record, history, Needs-attention item and acknowledge flow (not `TLS_REMOVED`, which means the endpoint stopped serving TLS).

## Overview

Spec 096 taught the Web and API importers to inventory the TLS certificate an endpoint serves and to flag when it changes. OpenShift Routes are the cluster's public endpoints, and many carry their own certificate, but the OpenShift importer ignores it. This feature gives Route certificates the same treatment: an opt-in setting makes each Route that declares its own certificate appear as a Certificate Component, with change detection and the Needs-attention acknowledge flow already used for web endpoints.

The defining difference from spec 096 is where the evidence comes from. Web endpoints are probed over the network; here the catalog only reads what the cluster says the Route is configured with. The certificate is the **public** certificate declared on the Route itself. The Route's private key, referenced Secrets and any live connection to the Route's host are never used. A Route that does not declare a certificate (it relies on the router's default certificate, or it is passthrough and the workload terminates TLS) is shown as having no tracked certificate; the catalog never guesses.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Route certificates appear in the catalog (Priority: P1)

A catalog owner with an OpenShift importer turns on Route certificate tracking. After the next run, every Route that declares its own certificate has a related Certificate Component showing the subject, issuer, alternative names, validity dates and key details, and the Route depends on it.

**Why this priority**: Without the inventory there is nothing to detect changes against, and it already answers "which certificates do our public routes depend on?".

**Independent Test**: Run an import against a cluster with one Route that declares a certificate and verify one Certificate Component exists with the expected details and that the Route depends on it. No second run is needed.

**Acceptance Scenarios**:

1. **Given** tracking is on and a Route declares a certificate, **When** the importer runs, **Then** exactly one Certificate Component exists for that Route with the leaf certificate's details, and the Route Component depends on it.
2. **Given** the declared certificate is expired or self-signed, **When** the importer runs, **Then** it is still recorded with its validity dates, and the Route's operational status is unaffected.
3. **Given** a Route with edge or re-encrypt termination that declares no certificate, or a passthrough Route, **When** the importer runs, **Then** no Certificate Component is created for it and nothing is reported as an error.
4. **Given** tracking is off (the default), **When** the importer runs, **Then** no Certificate Component is created and no extra data is requested from the cluster beyond what Routes already provide.

---

### User Story 2 - Unchanged certificates leave the record untouched (Priority: P1)

An operator does not want noise. Re-running against an unchanged Route must change nothing, and the first sighting of a certificate is a quiet baseline rather than an alert.

**Why this priority**: A change alert is only trustworthy if unchanged certificates are provably quiet.

**Independent Test**: Run twice against an unchanged cluster and verify the second run changes no record, timestamp, history entry or attention item.

**Acceptance Scenarios**:

1. **Given** a certificate already recorded, **When** a run sees the same certificate, **Then** the record, its timestamps, history and attention items are unchanged.
2. **Given** the first run that sees a Route's certificate, **When** the Certificate Component is created, **Then** no attention item is raised.

---

### User Story 3 - A changed certificate needs attention until acknowledged (Priority: P1)

When a Route's declared certificate is replaced, the operator sees a "Certificate changed" item in Needs attention, classified as renewed, issuer changed or identity changed, and can acknowledge it.

**Why this priority**: Detecting unexpected certificate changes on public routes is the point of tracking them.

**Independent Test**: Run, change the Route's certificate in the mock cluster, run again, and verify a classified attention item that disappears on acknowledgement and returns on a later change.

**Acceptance Scenarios**:

1. **Given** a recorded certificate, **When** the Route now declares a new certificate for the same subject and names, **Then** the record updates, the previous certificate is summarised, a history entry is written, and a "renewed" attention item appears.
2. **Given** the new certificate has a different issuer or a different subject/names, **When** the run completes, **Then** the item is classified as issuer changed or identity changed respectively.
3. **Given** a Route that previously declared a certificate and no longer does, **When** the run completes, **Then** the change is recorded with the classification "Certificate no longer declared", the previous certificate is summarised, a "certificate changed" attention item appears until acknowledged, and the Certificate Component is kept.
4. **Given** an unacknowledged change, **When** an editor acknowledges it, **Then** the item disappears and is recorded in history; a later change raises it again.

---

### User Story 4 - Safe, degrading, and easy to roll out (Priority: P2)

An administrator enables tracking per OpenShift configuration, without any new permission and without the importer ever touching private key material. A certificate that cannot be read leaves the existing record alone and never fails the run.

**Why this priority**: The data is sensitive-adjacent (it sits next to a private key in the same resource), so safe handling and graceful failure gate adoption.

**Independent Test**: Provide a Route whose certificate text is malformed and a Route whose resource also carries a private key; verify the run completes, the malformed Route's prior record is untouched with a visible marker, and no key material appears anywhere in the catalog, logs or run output.

**Acceptance Scenarios**:

1. **Given** a Route whose declared certificate cannot be parsed, **When** the importer runs, **Then** the run completes, the Route and every other Route are imported normally, any prior Certificate Component for that Route is left untouched, and a capability marker explains the Route's certificate was unreadable.
2. **Given** a Route resource that includes a private key, **When** the importer runs, **Then** the key is never read into any catalog record, log, error message or run output.
3. **Given** existing OpenShift configurations, **When** the feature ships, **Then** they run unchanged with tracking off and need no edit.

---

### Edge Cases

- A Route declares a certificate chain in one field: the first certificate is treated as the leaf; the rest are treated as issuers.
- A Route is deleted: its Certificate Component is retired by normal source-scoped reconciliation and its attention item no longer shows.
- Tracking is turned off after being on: Certificate Components follow normal reconciliation and stop being shown; nothing is deleted outright by the toggle itself.
- Two Routes declare the same certificate: each Route gets its own Certificate Component (identity is the Route, not the certificate).
- The Route's declared certificate is replaced while an earlier change is unacknowledged: the entry reflects the latest change and earlier before/after values stay in history.
- The importer runs in an Import Agent instead of the Hub: behaviour is identical.
- Routes whose certificate cannot be assessed for trust offline: the record states that trust was not assessed rather than claiming trusted or untrusted.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The OpenShift importer MUST gain a per-configuration opt-in setting for Route certificate tracking that defaults to off; existing configurations MUST keep working unchanged with no migration.
- **FR-002**: With the setting on, each Route that declares its own certificate MUST have exactly one Certificate Component whose identity is the Route, so a replacement updates it in place.
- **FR-003**: The certificate MUST be read only from the public certificate declared in the Route resource already listed by the importer. The importer MUST NOT read the Route's private key, any Secret or ConfigMap, or open any network connection to the Route's host.
- **FR-004**: The system MUST record the leaf certificate's subject, issuer, alternative names, serial number, validity start and end, key type and size, signature algorithm and fingerprint, plus the subject and fingerprint of any further certificates in the declared chain, using the same fields as Web/API certificate tracking.
- **FR-005**: An expired, self-signed or otherwise unusual certificate MUST still be recorded. Because no connection is made, the record MUST state that trust was not assessed rather than asserting trusted or untrusted.
- **FR-006**: A Route that declares no certificate (default router certificate, or passthrough termination) MUST have no Certificate Component and MUST NOT be reported as an error; the documentation MUST explain why.
- **FR-007**: The importer MUST NOT write to the catalog directly; it reports what it read, and the core decides whether anything changed.
- **FR-008**: On every run the system MUST compare the reported fingerprint with the stored one; when equal it MUST make no change to the record or its timestamps and add no history or attention item.
- **FR-009**: The first observation for a Route MUST be recorded as a baseline with no attention item.
- **FR-010**: When the fingerprint differs the system MUST update the record, retain a summary of the previous certificate, stamp the change time, and write a history entry classified renewed, issuer changed or identity changed, with before and after values, using the same classification rules as Web/API tracking.
- **FR-011**: A Route that previously declared a certificate and no longer does MUST be recorded with a new classification, "Certificate no longer declared" (distinct from "TLS removed", which means the endpoint stopped serving TLS), retaining a summary of the previous certificate, writing a history entry and raising the same Needs-attention item and acknowledge flow as other changes; the Certificate Component MUST be kept. A Route that later declares a certificate again MUST be treated as a normal change from the retained summary.
- **FR-012**: A certificate change MUST appear in Needs attention as the existing "certificate changed" kind, linking to the Certificate Component, while the change is newer than its last acknowledgement; users with edit permission MUST be able to acknowledge it, and a later change MUST raise it again.
- **FR-013**: When the configuration's existing "import declared dependencies" switch is on, each Route Component with a tracked certificate MUST show a dependency on its Certificate Component, declared by the importer for the same source and hideable like other imported dependencies. That switch MUST be allowed with Route certificate tracking alone (it no longer requires pod-image SBOMs). With it off, certificates are still tracked without the dependency.
- **FR-014**: Certificate Components MUST NOT affect the Route's operational status or derived Product health.
- **FR-015**: A certificate that cannot be read or parsed MUST NOT fail the run, retire any record or alter any prior certificate record; the Route is still imported and a capability marker records the problem for that Route and for the cluster. Failures that already fail a run (authentication, TLS to the cluster, cancellation, Route list forbidden) MUST be unchanged.
- **FR-016**: Private key material, certificate text and parser error text MUST NOT appear in logs, error messages, markers, run output or catalog fields other than the specified certificate summary fields.
- **FR-017**: Turning tracking off, deleting the Route, or removing the cluster from the configuration MUST follow normal source-scoped reconciliation for the Certificate Component.
- **FR-018**: The feature MUST NOT send notifications and MUST NOT raise items for approaching expiry.
- **FR-019**: The importer MUST NOT need any permission beyond what listing Routes already requires.
- **FR-020**: Documentation MUST be updated: the OpenShift importer guide (the new setting, what is and is not tracked, why default-certificate and passthrough Routes show none), the catalog usage guide where certificates are described, the roadmap, and the decision record, ratified with back-pointers on the decisions it amends.

### Key Entities

- **Route certificate**: The public certificate a Route declares for itself; the only evidence used.
- **Certificate Component**: Existing certificate-category Component, here one per Route that declares a certificate, holding current details, last change time, acknowledgement time and a summary of the previous certificate.
- **Certificate change / Needs-attention entry**: Existing change record and worklist item, unchanged in behaviour.
- **Capability marker**: Existing per-Route and per-cluster marker, extended to say a Route's certificate could not be read.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: After one run with tracking on, 100% of Routes that declare a valid certificate have a Certificate Component with complete details and a dependency from the Route.
- **SC-002**: Across 10 consecutive runs against an unchanged cluster, certificate records and timestamps are identical and zero history or attention items are added.
- **SC-003**: A replaced certificate is visible in Needs attention after the next run completes, with the correct classification.
- **SC-004**: A reviewer can acknowledge a change in two actions or fewer and the item is gone immediately afterwards.
- **SC-005**: With tracking off, runs request nothing new from the cluster and existing configurations produce identical catalog results.
- **SC-006**: A malformed certificate on any Route never causes a failed run, a retired record or an altered prior record; every other Route imports normally.
- **SC-007**: No private key text appears in any catalog field, log line, marker or run output across all test scenarios.
- **SC-008**: A new user can enable, interpret and troubleshoot Route certificate tracking, including why some Routes show no certificate, from the importer guide alone.

## Assumptions

- The Route's declared certificate field holds the Route's own public certificate (optionally followed by chain certificates); the importer already lists Routes and needs nothing more to read it.
- Routes that use the router's default certificate or passthrough termination have no certificate in the Route resource; that is a documented limit of reading only the cluster's declaration, not a defect.
- Trust cannot be assessed without a connection to the Route's host, so Route certificate records say so; the live handshake used by Web/API tracking is deliberately not reused here.
- The Needs-attention list is the only surface; notification delivery and expiry-threshold warnings remain separate future work.
- Acknowledgement uses the existing edit permission on Components; no new role is introduced.
- Certificate details are not secrets and may be shown to anyone who can see the Component.
- The dependency from a Route to its certificate reuses the existing declared-dependency switch and its "added by importer, hideable" behaviour; no new edge-governance concept is introduced.
- Certificates declared on Routes are not read from Secrets, so certificates managed through a referenced Secret are out of scope.
