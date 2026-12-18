# Feature Specification: Hub-Managed OpenShift Targets

**Feature Branch**: `104-openshift-hub-targets`

**Created**: 2026-12-18

**Status**: Shipped

**Input**: User description: "Hub-managed OpenShift targets (the last OpenShift follow-up in docs/roadmap.md, from ADR-138; ADR-138 Amendment 1 says Hub-managed targets are Docker-only today, see ADR-122 docker_targets and ADR-116). Extend the Hub-managed target registry so an operator can create, read, update and delete OpenShift cluster targets in the Hub (API + UI + OpenAPI + docs) and so importer-openshift can run on the Hub against a selected target, with allowlist validation, role/permission checks, auditing, secret handling via the credentials table (ADR-107), and a target picker in the importer config form. Mirror the Docker Hub-target precedent (spec 068) wherever possible and ratify any contract changes as ADR-138/ADR-122 amendments. Out of scope: multi-cluster discovery, new importer capabilities, security scanning."

## Overview

Today an OpenShift importer configuration carries its own connection: whoever can edit importer configurations types the cluster API address (and supplies the ServiceAccount token and optional CA certificate) directly into each configuration (ADR-138 Amendment 1). That works, but it has three weaknesses:

- **No curated allowlist.** Any user permitted to edit importer configurations can point the Hub at any reachable HTTPS address and have it send a bearer token there. Docker already solved this with administrator-curated, Hub-managed **targets** (ADR-122); OpenShift cannot use them because the registry is Docker-only.
- **Repetition and drift.** The same cluster address is retyped in every configuration that reads it, and a mistyped or changed address is fixed one configuration at a time.
- **No lifecycle control.** An administrator cannot see which clusters the Hub is allowed to reach, test one in isolation, or disable one (stopping every run against it) in a single action.

This feature extends the Hub-managed target registry so administrators can register **OpenShift cluster targets** — a named, non-secret route to a cluster API — and so importer configurations can *select* a target instead of typing an address. It mirrors the Docker target experience (list, create, view, edit label/description, enable/disable, test, delete, guided picker in the importer form). Secrets stay in credentials, exactly as for every other integration. Existing configurations that carry their own address keep working unchanged, and an OpenShift configuration moved onto a target keeps the same Source identity and history.

Multi-cluster discovery, any new importer capability, and security scanning are out of scope. Agent-executed OpenShift configurations continue to use their existing connection model (an Agent-local registry for OpenShift is not part of this feature).

## Clarifications

### Session 2026-12-18

- Q: Which OpenShift follow-up does this run deliver? → A: Hub-managed OpenShift targets — the only remaining OpenShift item on the roadmap.
- Q: Is a target mandatory for OpenShift configurations after this ships? → A: No. Selecting a target is additive and recommended; configurations carrying their own address keep working without migration. Forcing targets (disabling free-form addresses) is a possible later hardening setting.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - An administrator registers a cluster once (Priority: P1)

An administrator opens the target registry, adds an OpenShift target with a stable identifier, a display label and the cluster's HTTPS API address, and sees it in the registry list next to any Docker targets. They can open it, edit its label and description, and see which importer configurations use it.

**Why this priority**: The registry is the foundation; nothing else in the feature works without a way to create and curate targets.

**Independent Test**: As an administrator, create an OpenShift target, find it in the list, open its detail page, change its label, and confirm Docker targets are unaffected.

**Acceptance Scenarios**:

1. **Given** an administrator, **When** they create an OpenShift target with a valid HTTPS address, **Then** it appears in the registry list as enabled with its kind identified as OpenShift.
2. **Given** an existing target, **When** the administrator edits its label or description, **Then** the change persists and the address and identifier remain unchanged (route fields are immutable).
3. **Given** an address that is not HTTPS, contains credentials in the URL, or is malformed, **When** the administrator submits it, **Then** the target is rejected with a clear validation message and nothing is stored.
4. **Given** a target identifier already in use, **When** the administrator creates another target with it, **Then** the request is rejected as a conflict.
5. **Given** a non-administrator user, **When** they attempt any target management action, **Then** it is refused; read-only roles never see management controls.

---

### User Story 2 - Import a cluster through a selected target (Priority: P1)

A user who edits importer configurations creates (or edits) an OpenShift importer configuration, picks the cluster from a list of enabled targets instead of typing an address, links the ServiceAccount token (and optional CA certificate) credentials, and runs it on the Hub. The run imports the cluster exactly as before.

**Why this priority**: This is the user-visible payoff — targets must actually drive imports.

**Independent Test**: Create a target, create an OpenShift configuration that selects it with stored credentials, run it against a stubbed cluster, and confirm the same inventory and Source identity as an address-carrying configuration would produce.

**Acceptance Scenarios**:

1. **Given** an enabled target and stored credentials, **When** a user saves an OpenShift configuration selecting the target, **Then** the configuration saves with no address typed and a run connects only to the target's registered address.
2. **Given** an existing configuration that carries its own address, **When** it is switched to a target pointing at the same cluster, **Then** the next run reports the same Source and Components are reconciled, not duplicated or retired.
3. **Given** a configuration that selects a target, **When** a user attempts to also supply a free-form address in the same configuration, **Then** the save is rejected — one connection source per configuration.
4. **Given** the form, **When** the target list is empty or the user lacks permission to list targets, **Then** the form explains how to proceed and the address-carrying option remains available.
5. **Given** a missing or disabled target, **When** a user saves a configuration selecting it, **Then** the save is rejected with a controlled error.

---

### User Story 3 - Test and disable a target safely (Priority: P2)

An administrator verifies a target works (the address is reachable, the certificate trusted, the token accepted) with a read-only test that never lists inventory. They can disable a target — new selections, tests and runs stop, running imports against it are cancelled with a neutral reason — and re-enable it later.

**Why this priority**: Operability and incident response. The feature is useful without it but much riskier to run.

**Independent Test**: Test a target with good and bad credentials and an untrusted certificate; disable it during a run and confirm cancellation and the run's recorded reason.

**Acceptance Scenarios**:

1. **Given** a target and a configuration with valid credentials, **When** the administrator runs the test, **Then** they see success without any inventory being read or stored.
2. **Given** an unreachable address, an untrusted certificate or a rejected token, **When** tested, **Then** the result is a sanitized failure that never contains the token, certificate material or internal paths.
3. **Given** an active Hub run against a target, **When** the administrator disables it, **Then** the run is cancelled with a "target disabled" reason shown as neutral cancellation text, not as an error.
4. **Given** a disabled target, **When** a scheduled or manual run is dispatched for a configuration that references it, **Then** the run records a target-disabled failure instead of connecting; re-enabling restores normal runs.

---

### User Story 4 - Safe deletion and full audit trail (Priority: P2)

An administrator deletes an unused target. Deleting a target still referenced by any importer configuration is refused. Every target change is recorded in the audit trail without secrets.

**Why this priority**: Prevents breaking imports and satisfies the audit requirements the Docker registry already meets.

**Independent Test**: Delete an unreferenced target (succeeds); attempt to delete a referenced one (refused, naming how many configurations use it); inspect the Activity feed for created/updated/enabled/disabled/tested/deleted entries.

**Acceptance Scenarios**:

1. **Given** a target referenced by one or more configurations, **When** deletion is attempted, **Then** it is refused as in-use and nothing changes.
2. **Given** each lifecycle action, **When** it completes, **Then** an audit entry appears in the Activity feed with the target label and a non-secret route snapshot.
3. **Given** an audit entry, **When** it is read, **Then** it never contains tokens, certificates or other secret material.

---

### User Story 5 - Existing setups and Docker targets are unaffected (Priority: P2)

An organization with existing OpenShift configurations that carry their own address, Agent-executed configurations, and Docker targets upgrades and sees no change in behavior.

**Why this priority**: Regression safety for a registry shared with Docker.

**Independent Test**: Run the existing OpenShift (address-carrying and Agent) and Docker target suites unchanged; confirm Docker target list/create/test behave identically.

**Acceptance Scenarios**:

1. **Given** an existing address-carrying OpenShift configuration, **When** the new version runs, **Then** the run, Source identity and inventory are unchanged.
2. **Given** Docker targets, **When** the registry now also holds OpenShift targets, **Then** Docker target selection, tests, disabling and deletion behave exactly as before, and a Docker configuration can never select an OpenShift target (or vice versa).
3. **Given** an Agent-bound OpenShift configuration, **When** it runs, **Then** it uses its existing connection model and never consults the Hub registry.

### Edge Cases

- A target's address changes in reality (re-fronted cluster): route fields are immutable, so the administrator registers a new target and moves configurations; Source identity (cluster ID) keeps history intact.
- Two targets registered with different addresses that resolve to the same cluster: allowed; Source identity is the cluster's own ID, so Components are not duplicated.
- A configuration selects a target but its stored credentials are missing the token: save-time validation reports the missing credential key, as Docker does.
- A target is disabled while a configuration is mid-edit: the form still saves unrelated fields but the configuration cannot run until retargeted or re-enabled.
- Switching a configuration between Hub and Agent execution clears the target selection and credential selections (registries are executor-local).
- The registry list contains many targets of both kinds: list filters, sorting and paging work per the standard list contract.
- The target test is invoked on a target no configuration references: a clear message explains a linked configuration (or supplied credential) is needed to test.
- A hostile address (private link-local, cloud metadata) is registered: the registry is an administrator-only allowlist; the existing HTTPS-only, no-redirect, verified-TLS safeguards still apply to every request.

## Requirements *(mandatory)*

### Functional Requirements

#### Registry and lifecycle

- **FR-001**: The Hub-managed target registry MUST support OpenShift targets alongside Docker targets, each with an immutable identifier, mutable label and description, an enabled flag, and audit timestamps/actors. A target's kind MUST be fixed at creation.
- **FR-002**: An OpenShift target's route MUST consist of a single HTTPS cluster API address, validated at creation: HTTPS only, no embedded credentials, well-formed host, bounded length. Route fields MUST be immutable after creation; only label and description are editable.
- **FR-003**: Targets MUST carry no secret values. Tokens and CA certificates remain integration secrets in the credentials store (ADR-107), selected on the importer configuration.
- **FR-004**: Administrators MUST be able to create, list, view, edit (label/description), enable, disable, test and delete targets of either kind. Management actions MUST require the existing target permissions (administrator-only); read access follows the existing target read permission.
- **FR-005**: Deleting a target referenced by any importer configuration MUST be refused as in-use. Creating a duplicate identifier MUST be rejected as a conflict.
- **FR-006**: The target list MUST follow the standard list contract (paging, sorting, filtering) and MUST allow narrowing by kind; the existing Docker target API and screens MUST keep working unchanged.

#### Importer configuration and execution

- **FR-007**: OpenShift importer configurations MUST be able to select an enabled OpenShift target instead of carrying an address. Exactly one connection source (target or address) MUST be present; supplying both MUST be rejected.
- **FR-008**: Configurations carrying their own address MUST keep working unchanged; no migration is performed.
- **FR-009**: A run of a target-selecting configuration on the Hub MUST connect only to the target's registered address and MUST apply all existing OpenShift safeguards (HTTPS only, verified TLS, no redirects, token sent only to that host).
- **FR-010**: Source identity MUST be independent of how the connection is configured: the same cluster reached through a target or through an address reports the same Source.
- **FR-011**: Saving a configuration MUST validate that the selected target exists, is enabled, is of kind OpenShift, and that the linked stored credentials cover the required keys; each failure MUST produce a controlled, specific error.
- **FR-012**: A Docker configuration MUST NOT be able to select an OpenShift target and an OpenShift configuration MUST NOT be able to select a Docker target.
- **FR-013**: Agent-executed OpenShift configurations MUST keep their current connection model and MUST NOT consult the Hub registry; switching a configuration between Hub and Agent MUST clear its target and credential selections.

#### Testing, disabling and runs

- **FR-014**: The target test MUST verify reachability, certificate trust and token acceptance using a read-only identity probe only, never listing or storing inventory, and MUST return sanitized results.
- **FR-015**: Disabling a target MUST block new selection, tests and runs, request cancellation of active Hub runs and tests with a "target disabled" reason, and record a target-disabled outcome for runs dispatched afterwards. Re-enabling MUST restore normal operation.
- **FR-016**: Run history MUST present target-disabled cancellation as neutral cancellation text distinct from failures.

#### Audit, API and documentation

- **FR-017**: Every create, update, enable, disable, test and delete MUST be audited with the actor, target label and a non-secret route snapshot, and appear in the Activity feed.
- **FR-018**: All target endpoints MUST be authenticated, validate input strictly (rejecting unknown fields), return controlled error codes without leaking internals, and be reflected in the API contract document in the same change.
- **FR-019**: The importer configuration form MUST offer a target picker for OpenShift (listing enabled OpenShift targets), explain an empty list, keep the address option available, and never display secret values.
- **FR-020**: The registry list and detail screens MUST identify each target's kind, show enabled state, and show which configurations reference the target.
- **FR-021**: The OpenShift importer guide, deployment/credentials guidance, API reference, ADR-138 and ADR-122 (amendments with back-pointers), and the roadmap MUST be updated in the same change.

### Key Entities

- **Hub-managed target**: an administrator-curated, non-secret route the Hub is allowed to use; has a kind (Docker or OpenShift), immutable identifier, label, description, enabled state and audit metadata.
- **OpenShift target route**: the single HTTPS cluster API address of an OpenShift target.
- **Importer configuration (OpenShift)**: gains an alternative to the typed address — a reference to an OpenShift target; still links credentials for the token and optional CA certificate.
- **Run cancellation reason**: existing "target disabled" reason, now also produced for OpenShift runs.
- **Audit entry (target)**: existing target audit event types, now covering OpenShift targets.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: An administrator can register an OpenShift cluster and have a user import it through the picker, without typing the cluster address into the configuration, in under 5 minutes using only the importer guide.
- **SC-002**: 100% of Hub runs for target-selecting configurations connect only to the target's registered address; 0 requests reach any other host in hostile fixtures (altered address in the configuration, redirects).
- **SC-003**: Moving an address-carrying configuration onto a target for the same cluster produces 0 duplicate Sources and 0 retired Components on the next run.
- **SC-004**: Across all target actions, audit entries, API responses, logs and run records contain 0 tokens, certificate bodies or other secret material.
- **SC-005**: Disabling a target cancels 100% of its active Hub runs, each recorded with the neutral target-disabled reason, and no run starts against it until re-enabled.
- **SC-006**: The existing Docker target and address-carrying/Agent OpenShift suites pass unchanged; no existing configuration requires migration.
- **SC-007**: Deleting a referenced target is refused in 100% of cases and never leaves a configuration pointing at a missing target.

## Assumptions

- The registry is single-organization and administrator-curated; no per-user or per-team target ownership.
- The route of an OpenShift target is just the HTTPS API address; the ServiceAccount token and optional CA certificate stay as integration secrets selected on the configuration, mirroring how Docker routes name credential keys without containing secrets.
- Selecting a target is additive; making targets mandatory (disabling free-form addresses) and an Agent-local OpenShift registry are possible later work, not part of this feature.
- The identity probe used by the target test is a read-only, already-permitted cluster read; no new cluster permission is required.
- Existing target permissions, error codes for in-use/disabled/not-found targets, and the "target disabled" cancellation reason are reused; contract changes (kind discriminator, new configuration field, OpenShift profile schema) are ratified as ADR-122 and ADR-138 amendments during planning.
- The importer's manifest and version advance and generated importer docs are regenerated; UI copy follows the CONTEXT.md vocabulary.
- Multi-cluster discovery, new importer capabilities and security scanning remain out of scope.
