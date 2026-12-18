# Feature Specification: OpenShift Mandatory Hub-Managed Target

**Feature Branch**: `105-openshift-mandatory-target`

**Created**: 2026-12-18

**Status**: Shipped

**Input**: User description: "OpenShift mandatory Hub-managed target: an administrator setting that makes Hub-managed OpenShift targets mandatory so OpenShift importer configurations can no longer carry a typed endpoint (follow-up from ADR-138 Amendment 9 / spec 104; roadmap Next item 3, first half). Out of scope: the Agent-local OpenShift registry, target consolidation, multi-cluster discovery."

## Context

Spec 104 let an administrator register OpenShift cluster API addresses as
Hub-managed targets and let importer configurations select one. It kept the
typed address as an equal alternative, so anyone who can edit importer
configurations can still point the Hub at an arbitrary HTTPS address and send
a ServiceAccount token to it. Organisations that want the registry to be an
allowlist need a way to close that door. This feature adds one workspace
setting that makes the registry mandatory for Hub-run OpenShift imports.

## Clarifications

### Session 2026-12-18

- Q: Should enforcement also stop *runs* of existing address-carrying configurations? → A: No. The setting governs what can be saved; existing configurations keep running and are flagged for conversion, so turning the setting on never causes an unplanned import outage.
- Q: Who can see the setting value? → A: Administrators. Creating and editing importer configurations is administrator-only today, so the same permission that changes the setting also reads it; the value carries no secret. If configuration management is ever delegated, read access to this one value must be delegated with it.
- Q: Does the setting apply to Agent-run OpenShift configurations? → A: No. Agents have no target registry (a separate follow-up), so Agent-bound configurations keep their typed address and are exempt.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Administrator requires registered targets (Priority: P1)

An administrator turns on "Require Hub-managed targets for OpenShift" in the
workspace settings. From then on, no one can create or change a Hub-run
OpenShift importer configuration to use a typed cluster address; the only way
to point it at a cluster is to select a registered, enabled target.

**Why this priority**: This is the whole feature — it converts the registry
from an option into an enforced allowlist.

**Independent Test**: Enable the setting, then try to create an OpenShift
configuration with a typed address and again with a selected target; the first
is refused with a specific message, the second succeeds.

**Acceptance Scenarios**:

1. **Given** the setting is on, **When** a user creates a Hub-run OpenShift configuration with a typed address, **Then** the save is refused with a specific, non-secret message saying a registered target is required.
2. **Given** the setting is on, **When** a user creates a Hub-run OpenShift configuration that selects an enabled OpenShift target, **Then** it is created normally.
3. **Given** the setting is off (the default), **When** a user creates a configuration with a typed address, **Then** it behaves exactly as before this feature.
4. **Given** the setting is on, **When** a user edits a configuration and changes its connection to a typed address, **Then** the change is refused the same way.

---

### User Story 2 - Importer form guides users to targets (Priority: P2)

When the setting is on, the importer form for OpenShift offers only the
Hub-managed target option, explains why, and — if no enabled target exists —
tells the user to ask an administrator to register one.

**Why this priority**: Without guidance, enforcement would surface only as a
save error, which is confusing.

**Independent Test**: With the setting on, open the OpenShift importer form and
confirm there is no typed-address option and the explanation is visible; with
no targets registered, confirm the empty-state message.

**Acceptance Scenarios**:

1. **Given** the setting is on, **When** a user opens the OpenShift importer form, **Then** the typed-address option is not offered and a short note explains that the workspace requires registered targets.
2. **Given** the setting is on and no enabled target exists, **When** the user opens the form, **Then** it explains that an administrator must register a target first.
3. **Given** the setting is off, **When** the user opens the form, **Then** both connection options appear as before.

---

### User Story 3 - Existing address-carrying configurations stay visible and convertible (Priority: P2)

Configurations that already carry a typed address keep running after the
setting is turned on. They are clearly flagged as not compliant so an
administrator can find and convert them, and converting one to a target keeps
its history.

**Why this priority**: Turning on the setting must be safe for a workspace
with live imports, and administrators need a way to finish the migration.

**Independent Test**: Create an address-carrying configuration, turn the
setting on, confirm it still runs and shows a "typed address — not allowed by
workspace policy" flag, then edit it to select a target for the same cluster
and confirm the same Source and Components continue.

**Acceptance Scenarios**:

1. **Given** an address-carrying configuration exists and the setting is turned on, **When** its next scheduled or manual run starts, **Then** the run proceeds as before.
2. **Given** such a configuration, **When** an administrator views the importer list or the setting, **Then** non-compliant configurations are flagged and counted.
3. **Given** such a configuration, **When** a user changes only its label, schedule or paused state, **Then** the change is accepted without conversion.
4. **Given** such a configuration, **When** a user edits it and selects a target, **Then** it saves, and its Source, Components and run history continue unchanged.
5. **Given** such a configuration, **When** a user saves it with a changed connection that is still a typed address, **Then** the save is refused.

---

### User Story 4 - Administrator audits and reverses the policy (Priority: P3)

Turning the setting on or off is recorded in the Activity feed with the actor,
and turning it off restores the typed-address option without altering any
configuration.

**Why this priority**: Governance changes must be traceable and reversible.

**Independent Test**: Toggle the setting on and off and confirm two Activity
entries and no change to existing configurations.

**Acceptance Scenarios**:

1. **Given** an administrator, **When** they change the setting, **Then** an Activity entry records the actor, the old and new value, and the number of non-compliant configurations at that moment.
2. **Given** the setting is turned off, **When** users create or edit configurations, **Then** typed addresses are accepted again and no existing configuration changed.
3. **Given** a non-administrator, **When** they try to change the setting, **Then** it is refused.

---

### Edge Cases

- A configuration was saved with a typed address, the setting is on, and its run is triggered: the run proceeds (grandfathered) — enforcement is on save, not on run.
- The setting is on and a configuration is Agent-run: the typed address is accepted and the form keeps showing it, because Agents cannot use the registry.
- The setting is on and a user switches a configuration from an Agent to the Hub: the connection must then be a target; the saved typed address is not carried over silently.
- The setting is on and the selected target is later disabled or deleted: existing target rules apply unchanged (run fails with the target-disabled outcome; delete is blocked while in use).
- The setting is turned on while no OpenShift target exists: the setting still saves; Hub-run OpenShift configurations cannot be created until a target is registered, and the settings screen says so.
- A non-OpenShift importer configuration is saved while the setting is on: unaffected.
- The setting is toggled concurrently with a configuration save: the save is evaluated against the setting value committed at the time it is checked; no half-applied state.

## Requirements *(mandatory)*

### Functional Requirements

**Setting**

- **FR-001**: The workspace settings MUST include a boolean "Require Hub-managed targets for OpenShift", default off, changeable only through the existing administrator-only settings permission, and readable by the same administrators who manage importer configurations (the importer form needs it to explain the policy).
- **FR-002**: With the setting off, all behavior MUST be identical to before this feature, and no migration or data change MUST occur for any existing configuration.
- **FR-003**: Changing the setting MUST be audited with the actor, the previous and new value, and the count of non-compliant configurations at that moment, and MUST appear in the Activity feed.

**Save-time enforcement**

- **FR-004**: With the setting on, creating or updating a Hub-run OpenShift importer configuration so that its connection is a typed address MUST be refused with a controlled, specific, non-secret error; selecting an enabled OpenShift target MUST be accepted under the existing target rules.
- **FR-005**: With the setting on, a Hub-run OpenShift configuration MUST carry exactly one connection source, and that source MUST be a target (the either/or rule from spec 104 becomes "target only").
- **FR-006**: Enforcement MUST apply to every entry point that can save a configuration (UI and API alike); the importer form is guidance, not the control.
- **FR-007**: Updates that do not change the connection (label, schedule, paused state, filters, other options) MUST remain accepted for a non-compliant existing configuration; any update that changes the connection MUST satisfy FR-004.
- **FR-008**: Agent-run OpenShift configurations and all non-OpenShift importer configurations MUST be exempt from the setting.
- **FR-009**: Switching an OpenShift configuration from an Agent to the Hub MUST be evaluated as a new Hub connection under FR-004.

**Run behavior and visibility**

- **FR-010**: Enforcement MUST NOT block or alter runs of existing address-carrying configurations; their schedule, manual triggers and Source identity are unchanged.
- **FR-011**: Existing Hub-run OpenShift configurations that carry a typed address while the setting is on MUST be flagged as not compliant wherever configurations are listed or shown, and the number of such configurations MUST be shown next to the setting.
- **FR-012**: Converting a flagged configuration to a target for the same cluster MUST preserve its Source, Components and run history (identity is independent of how the connection is configured, per spec 104).

**Importer form**

- **FR-013**: With the setting on, the OpenShift importer form MUST NOT offer the typed-address option, MUST explain why, and MUST tell the user to ask an administrator when no enabled target exists; with the setting off it MUST behave as before.
- **FR-014**: The form MUST learn the setting without requiring a page reload after an administrator changes it (it reflects the current value at the time the form is opened or saved).

**Documentation and contract**

- **FR-015**: The API contract, the OpenShift importer guide (including the migration path from typed addresses to targets), the credentials/deployment guidance, ADR-138 Amendment 10 with back-pointers (ADR-071, ADR-138 Amendment 9), and the roadmap MUST be updated in the same change.

### Key Entities

- **Workspace setting "require Hub-managed OpenShift targets"**: one boolean on the existing workspace settings, default off; changes are audited.
- **Non-compliant configuration**: a derived view — a Hub-run OpenShift importer configuration that carries a typed address while the setting is on. It is not stored; it is computed from existing configurations.
- **OpenShift target / importer configuration / Source**: unchanged from spec 104.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: With the setting on, 100% of attempts to save a Hub-run OpenShift configuration with a typed address — through the UI or directly through the API — are refused, and 100% of saves that select an enabled target succeed.
- **SC-002**: Turning the setting on or off causes 0 changes to existing configurations and 0 interrupted or newly failing runs.
- **SC-003**: An administrator can identify every non-compliant configuration, and convert one to a target, in under 3 minutes using only the importer guide.
- **SC-004**: Converting a configuration to a target for the same cluster produces 0 duplicate Sources and 0 retired Components on the next run.
- **SC-005**: Every setting change is visible in the Activity feed with actor, old and new value, and non-compliant count.
- **SC-006**: With the setting off, the existing OpenShift importer and target suites pass unchanged.

## Assumptions

- The setting lives with the other workspace settings and reuses the existing administrator-only settings permission and audit path; no new permission is introduced.
- "Hub-run" means a configuration not bound to an Import Agent; Agent-run configurations are out of scope until an Agent-local registry exists (roadmap Next item 3, second half).
- Grandfathering means enforcement is on save only; there is no automatic migration of typed addresses to targets, because a typed address does not identify which registered target (if any) it corresponds to.
- A configuration's "connection" for FR-007 means the typed address, the selected target, or the executor (Hub vs Agent); other fields are not connection changes.
- The importer-list flag and the non-compliant count are informational and do not require a new stored field.
- Target consolidation, the Agent-local registry and multi-cluster discovery are separate specs.
