# Feature Specification: TLS certificate tracking in Web/API importers

**Feature Branch**: `096-tls-certificate-tracking`

**Created**: 2026-12-17

**Status**: Shipped

**Input**: User description: "Add TLS certificate tracking as a feature of the existing web-url and api-url importers (not a new importer). Design settled in ADR-137: per-instance opt-out flag (default on for https); one Certificate Component per tracked endpoint instance; change detection on every run with no write when unchanged; a certificate change surfaces as a Needs-attention entry until acknowledged; no expiry-threshold entries and no notification delivery."

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Certificates appear in the catalog automatically (Priority: P1)

A catalog owner has a Web/API importer collection with HTTPS endpoints. After the next import run, each HTTPS endpoint instance has a related Certificate Component showing who issued the certificate, its subject and alternative names, validity dates, key details, and whether it is trusted. The endpoint's Component shows a dependency on its certificate.

**Why this priority**: Without inventory there is nothing to detect changes against; it delivers standalone value (visibility into which certificates the product depends on).

**Independent Test**: Run an import against an HTTPS endpoint with a known certificate; verify a Certificate Component exists with the expected details and that the endpoint Component depends on it. No second run is needed.

**Acceptance Scenarios**:

1. **Given** an HTTPS endpoint instance with tracking at its default, **When** the importer runs, **Then** one Certificate Component exists for that instance with the leaf certificate's details and the endpoint Component depends on it.
2. **Given** an endpoint serving an expired, self-signed or otherwise untrusted certificate, **When** the importer runs, **Then** the certificate is still recorded, marked untrusted with the reason, and the endpoint's operational status is unaffected.
3. **Given** an `http://` endpoint, **When** the importer runs, **Then** no Certificate Component is created and no error is shown.
4. **Given** an HTTPS instance whose tracking is turned off, **When** the importer runs, **Then** no Certificate Component is created for it, and an existing one is retired through normal source reconciliation.

---

### User Story 2 - Unchanged certificates leave the record untouched (Priority: P1)

On every later run, if the certificate is the same, the catalog record is left exactly as it was.

**Why this priority**: Prevents noise in the audit trail and "last updated" signals; it is the baseline guarantee that makes change detection trustworthy.

**Independent Test**: Run twice against an unchanged endpoint; verify the Certificate Component's stored values and update timestamps are identical and no history entry or attention entry is added.

**Acceptance Scenarios**:

1. **Given** a tracked certificate already recorded, **When** the importer runs and the endpoint serves the same certificate, **Then** nothing about the record changes and no attention entry appears.
2. **Given** the first time a certificate is ever seen for an instance, **When** the importer runs, **Then** it is recorded as the baseline with no attention entry.
3. **Given** the endpoint is unreachable or the secure handshake fails transiently, **When** the importer runs, **Then** the stored certificate is left untouched and no attention entry appears.

---

### User Story 3 - A changed certificate needs attention until acknowledged (Priority: P1)

When the endpoint starts serving a different certificate, the record is updated, the change is classified and recorded in history, and a "certificate changed" entry appears in Needs attention. A user reviews it and acknowledges it, which removes the entry. A further change raises it again.

**Why this priority**: This is the core ask: noticing and surfacing certificate changes.

**Independent Test**: Record a certificate, then serve a different one and run again; verify the record updates, a classified history entry exists, the Needs-attention list shows the entry, acknowledging removes it, and a third certificate re-raises it.

**Acceptance Scenarios**:

1. **Given** a recorded certificate, **When** the endpoint serves a certificate with a different fingerprint, **Then** the record shows the new details, retains a summary of the previous certificate, and a history entry records the classification and before/after values.
2. **Given** a change with the same subject and names but new dates, **Then** it is classified as a renewal; a different issuer is classified as an issuer change; different subject or names as an identity change.
3. **Given** an endpoint that previously served a certificate now answers over plain HTTP only, **When** the importer runs, **Then** the change is classified as TLS removed, raises an attention entry, and the Component is kept.
4. **Given** an unacknowledged change entry, **When** a user with edit permission acknowledges it, **Then** the entry disappears from Needs attention and the acknowledgement is recorded in history.
5. **Given** an acknowledged change, **When** the certificate changes again, **Then** a new attention entry appears.
6. **Given** a user without edit permission, **When** they try to acknowledge, **Then** the action is refused.

---

### User Story 4 - Configuring tracking per endpoint (Priority: P2)

A catalog owner can turn tracking off (or back on) for individual HTTPS instances in the Web/API importer configuration, and the importer guides explain the feature, what is stored, and what is not.

**Why this priority**: Opt-out is needed for noisy or irrelevant endpoints but the default behaviour already delivers the value.

**Independent Test**: Edit an instance's tracking setting and run the importer; verify behaviour matches Story 1 scenarios 3 and 4.

**Acceptance Scenarios**:

1. **Given** an existing configuration created before this feature, **When** it is next run, **Then** HTTPS instances are tracked by default without any manual edit or migration.
2. **Given** the importer configuration form, **When** a user edits an instance, **Then** they can see and change whether its certificate is tracked.

---

### Edge Cases

- Endpoint behind a redirect or serving different certificates by hostname: the certificate for the configured instance URL's host is the one tracked.
- Endpoint URL points to a disallowed or private target: the same URL-safety rules as existing probes apply, and the instance is not contacted for certificate capture.
- Certificate served alternates between several valid certificates (load-balanced fleet): each run compares to the last stored one, so flapping raises repeated changes; this is accepted and documented, not suppressed.
- Same instance reported by two Sources: one Certificate Component is shared and stays active while any Source reports it.
- Run executed by an Import Agent instead of the Hub: behaviour is identical.
- Certificate changed while an earlier change is still unacknowledged: the entry reflects the latest change and the earlier before/after values remain in history.
- Endpoint removed from the collection: its Certificate Component is retired by normal reconciliation and its attention entry no longer shows.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The Web URL and API URL importers MUST gain certificate tracking as part of their existing behaviour; no new importer is introduced.
- **FR-002**: Each instance MUST have a tracking setting that defaults to on for `https://` URLs and has no effect for `http://` URLs; existing configurations MUST keep working with no migration.
- **FR-003**: For each tracked instance the system MUST maintain exactly one Certificate Component whose identity is the endpoint instance, not the certificate, so renewals update it in place.
- **FR-004**: The system MUST record the leaf certificate's subject, issuer, alternative names, serial number, validity start and end, key type and size, signature algorithm, and fingerprint, plus the issuer's subject and fingerprint for the rest of the chain.
- **FR-005**: The system MUST capture the certificate even when it is expired, self-signed or untrusted, and MUST record whether it is trusted and the reason when it is not.
- **FR-006**: Certificate capture MUST follow the same URL-safety rules as existing endpoint probes.
- **FR-007**: The importer MUST NOT write to the catalog directly; it only reports what it observed, and the core decides whether anything changed.
- **FR-008**: On every run the system MUST compare the reported fingerprint with the stored one; when equal, it MUST make no change to the record or its timestamps and add no history or attention entry.
- **FR-009**: The first observation for an instance MUST be recorded as a baseline with no attention entry.
- **FR-010**: A transient failure to obtain a certificate MUST leave the stored record untouched and raise nothing.
- **FR-011**: When the fingerprint differs, the system MUST update the record, retain a summary of the previous certificate, stamp the change time, and write a history entry with a classification of renewed, issuer changed, identity changed, or TLS removed, plus before and after values.
- **FR-012**: When a previously tracked endpoint no longer serves TLS, the system MUST classify the change as TLS removed, raise an attention entry, and keep the Component.
- **FR-013**: A Certificate change MUST appear in Needs attention as its own kind, with a one-line description of the classification, linking to the Certificate Component, for as long as the change is newer than its last acknowledgement.
- **FR-014**: Users with edit permission MUST be able to acknowledge a certificate change from the entry or the Component; acknowledgement MUST be recorded in history and MUST remove the entry; a later change MUST raise it again.
- **FR-015**: Each tracked endpoint Component MUST show a dependency on its Certificate Component, declared by the importer for the same source.
- **FR-016**: Certificate Components MUST NOT affect the endpoint's operational status or the derived Product health.
- **FR-017**: Turning tracking off or removing the instance MUST follow normal source-scoped reconciliation for the Certificate Component.
- **FR-018**: The feature MUST NOT send notifications and MUST NOT raise entries for approaching expiry.
- **FR-019**: Documentation MUST be updated: both importer guides, the catalog usage guide, the URL checks guide (alerting note), the API reference and contract, the roadmap, and the vocabulary; the decision MUST be ratified with back-pointers on the amended decisions.
- **FR-020**: Importer manifest version numbers MUST NOT change in this work; a minor release note entry is added and the version bump is deferred for later consolidation.

### Key Entities

- **Certificate Component**: A catalog Component of the certificate category, one per tracked endpoint instance, holding the current certificate details, trust result, last change time, acknowledgement time, and a summary of the previous certificate.
- **Certificate change**: A recorded event with classification and before/after values; drives the Needs-attention entry.
- **Needs-attention entry (certificate changed)**: A dashboard worklist item shown while a change is unacknowledged.
- **Tracked endpoint instance**: An existing Web/API importer instance with certificate tracking enabled.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: After one import run, 100% of HTTPS instances with tracking enabled have a Certificate Component with complete details.
- **SC-002**: Across 10 consecutive runs against an unchanged certificate, the record and its timestamps are identical and zero history or attention entries are added.
- **SC-003**: A certificate change is visible in Needs attention after the next import run completes, with the correct classification.
- **SC-004**: A reviewer can acknowledge a change in two actions or fewer, and the entry is gone immediately afterwards.
- **SC-005**: Existing Web/API configurations run without edits, and endpoint operational status and Product health are unchanged for them.
- **SC-006**: Importer guides let a new user enable, disable, and interpret certificate tracking without reading any other document.

## Assumptions

- The Needs-attention list is the only surface for this feature; email, webhook, and other delivery remain future work.
- Expiry-threshold warnings are a separate follow-up.
- A certificate flapping between valid certificates behind a load balancer will produce repeated changes; per-endpoint suppression is out of scope.
- Acknowledgement uses the existing edit permission on Components; no new role is introduced.
- Both importers share one behaviour and one set of documentation structure.
- Certificate details are not secrets and may be shown to any user who can see the Component.
