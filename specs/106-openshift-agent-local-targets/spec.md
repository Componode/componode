# Feature Specification: OpenShift Agent-Local Target Registry

**Feature Branch**: `106-openshift-agent-local-targets`

**Created**: 2026-12-19

**Status**: Shipped

**Input**: User description: "OpenShift Agent-local target registry: let Agent-run OpenShift importer configurations resolve registered, trusted OpenShift access routes from an Agent-local registry (mirroring the Agent's docker-targets.json from ADR-116 A5), so Agent-bound configs can use `targetId` like Hub-run ones, and the mandatory-target workspace policy (spec 105, ADR-138 Amendment 10) no longer has to exempt Agent-bound OpenShift configurations. Follow-up from ADR-138 Amendments 9 and 10 (\"OpenShift hardening\" on docs/roadmap.md Next list)."

## Context

Spec 104 let an administrator register OpenShift cluster addresses as
Hub-managed targets; spec 105 added a workspace policy that makes those
targets mandatory for Hub-run imports. Both stop at the Import Agent: an
Agent never reads the Hub registry, so Agent-run OpenShift configurations
still carry a typed cluster address and the policy exempts them. The Docker
importer solved the same problem for Agents differently — the operator who
provisions the Agent places a read-only allowlist file next to its other
secrets, and configurations reference an entry by ID. The Hub never stores
or sees those access routes.

This feature gives OpenShift the same Agent-side allowlist. Agent-run
OpenShift configurations can select a target ID that the Agent's own
registry resolves, and the mandatory-target policy can then cover Agent-run
configurations too, closing the last typed-address path.

## Clarifications

### Session 2026-12-19

- Q: Does the Hub validate that an Agent-side target ID exists? → A: No. The Hub never stores Agent-local profiles (ADR-116). It validates the ID's shape only; the Agent is the authority and fails the run (or the credential test) with a specific, non-secret target-resolution outcome when the ID is not in its registry.
- Q: Does the mandatory-target policy now apply to Agent-run configurations? → A: Yes. With the setting on, an Agent-run OpenShift configuration must also select a target ID instead of a typed address. Existing Agent-run configurations that carry a typed address are grandfathered exactly like Hub-run ones (they keep running and are flagged and counted).
- Q: Is the typed address still allowed on an Agent-run configuration when the policy is off? → A: Yes. Spec 104's either/or rule (exactly one of address or target) is unchanged for both executors.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Agent operator allowlists a cluster; Agent-run import uses it (Priority: P1)

An operator provisions an Import Agent with an OpenShift target registry file
listing the cluster addresses that Agent is allowed to reach. An
administrator then creates an Agent-run OpenShift importer configuration that
selects one of those target IDs instead of typing an address. The Agent
resolves the ID locally, imports the cluster, and the catalog shows the same
assets as an address-carrying configuration would.

**Why this priority**: This is the whole capability — without it Agents
cannot use registered targets at all.

**Independent Test**: Provision an Agent registry with one OpenShift target,
create an Agent-run configuration selecting that ID, run it, and confirm the
run completes and imports assets; repeat with an ID missing from the
registry and confirm a specific target-resolution failure.

**Acceptance Scenarios**:

1. **Given** an Agent whose registry lists target `prod-ocp`, **When** an administrator saves an Agent-run OpenShift configuration selecting `prod-ocp`, **Then** it saves and a run on that Agent resolves the address from the Agent's registry and imports normally.
2. **Given** an Agent-run configuration selecting an ID absent from the Agent's registry, **When** a run starts, **Then** the run fails with a specific, non-secret target-resolution outcome and nothing is imported or retired.
3. **Given** an Agent with no OpenShift registry file or a malformed one, **When** a run (or credential test) needs it, **Then** it fails closed with a non-secret message and the Agent stays up.
4. **Given** an Agent-run configuration that selects a target, **When** the configuration is saved, **Then** the Hub never stores or transmits the resolved cluster address.
5. **Given** an Agent-run configuration with a typed address and the policy off, **When** it runs, **Then** it behaves exactly as before this feature.

---

### User Story 2 - Mandatory-target policy covers Agent-run configurations (Priority: P1)

With "Require Hub-managed targets for OpenShift" on, an administrator can no
longer save an Agent-run OpenShift configuration with a typed address; it
must select a target ID. Existing Agent-run address-carrying configurations
keep running and are flagged and counted like Hub-run ones.

**Why this priority**: This is the stated motivation — removing the Agent
exemption makes the policy a complete allowlist.

**Independent Test**: Turn the policy on; attempt to save an Agent-run
configuration with a typed address (refused) and with a target ID (accepted);
confirm an existing Agent-run typed-address configuration still runs and is
counted as non-compliant.

**Acceptance Scenarios**:

1. **Given** the policy is on, **When** a user creates or edits an Agent-run OpenShift configuration so its connection is a typed address, **Then** the save is refused with the existing "target required" outcome.
2. **Given** the policy is on, **When** a user saves an Agent-run configuration selecting a target ID, **Then** it is accepted.
3. **Given** the policy is on and an Agent-run configuration already carries a typed address, **When** its label, schedule or paused state changes, **Then** the change is accepted; **and** its next run proceeds.
4. **Given** the policy is on, **When** an administrator views the setting or the importer list, **Then** non-compliant Agent-run configurations are flagged and included in the count.
5. **Given** the policy is on, **When** a Hub-run configuration is switched to an Agent (or the reverse) with a typed address, **Then** the switch is refused as a new connection.

---

### User Story 3 - Importer form and credential test work for Agent-run targets (Priority: P2)

On the OpenShift importer form, choosing an Agent as executor lets the user
enter a target ID (free text, since the Hub cannot list the Agent's registry)
instead of an address, with the same policy explanation as the Hub path. The
credential test for an Agent-run configuration resolves the target on the
Agent just as a real run would.

**Why this priority**: Makes the capability usable without API calls, and
catches a wrong ID before the first scheduled run.

**Independent Test**: In the form, select an Agent, enter a target ID, run the
credential test against an Agent with and without that ID in its registry,
and confirm pass / specific failure.

**Acceptance Scenarios**:

1. **Given** the form with an Agent selected and the policy off, **When** the user chooses the target option, **Then** a target ID field is shown with help text explaining that the ID must exist in the Agent's registry; the address option remains.
2. **Given** the policy is on, **When** an Agent is selected, **Then** only the target ID option is shown with the policy explanation.
3. **Given** an Agent-run configuration selecting a target ID, **When** the user runs the credential test, **Then** the Agent resolves the target and tests with the stored token; an unknown ID yields a specific non-secret failure.

---

### User Story 4 - Operator documentation (Priority: P3)

The operator can follow the OpenShift importer guide and deployment docs to
create the Agent's OpenShift registry file, understand that the registry is
the allowlist and that IDs are immutable route identifiers, and convert an
Agent-run typed-address configuration to a target without losing its Source,
Components or history.

**Why this priority**: The feature is only usable if operators can provision
the file correctly.

**Independent Test**: Follow the documented steps on a fresh Agent and
complete a run.

**Acceptance Scenarios**:

1. **Given** the guide, **When** an operator follows it, **Then** they can provision the registry, select the ID, and complete a run.
2. **Given** a converted configuration for the same cluster, **When** it next runs, **Then** its Source, Components and history continue (identity is the cluster, not the connection method).

---

### Edge Cases

- A target ID that exists on the Hub registry but not on the Agent: the Agent's registry is the only authority for Agent-run configurations; the run fails with the target-resolution outcome.
- Two Agents with different registries use the same ID for different addresses: allowed; the ID is only meaningful per Agent. The Source is still identified by cluster ID, so both reporting the same cluster collapse onto one Source as today.
- An operator edits a registry entry's address in place: documented as unsupported — a changed route needs a new ID; if the cluster behind it differs, source identity changes accordingly.
- The registry entry fails the same address safeguards as a typed address (HTTPS only, no embedded credentials, verified TLS, redirects never followed): the run fails with a non-secret outcome.
- A configuration switches from Hub to Agent (or back): selection and credentials are cleared as today; a target ID chosen for one executor is not carried to the other.
- An Agent running an older version without OpenShift registry support: it must refuse the job with a clear incompatibility outcome rather than silently ignore the target ID.
- The policy is on while an Agent's registry is not provisioned yet: configurations can still be saved (the Hub cannot know), but runs and credential tests fail closed with the non-secret "not provisioned" outcome.

## Requirements *(mandatory)*

### Functional Requirements

**Agent registry**

- **FR-001**: An Import Agent MUST be able to resolve OpenShift target IDs from a read-only, operator-provisioned registry in the same location convention and format family as its existing target registries; the registry is the complete allowlist and is read fresh for every job.
- **FR-002**: A missing, unreadable or malformed registry, or an ID absent from it, MUST fail only that job (or credential test) with a controlled, specific, non-secret outcome and MUST NOT take the Agent down or leak file paths, addresses or contents.
- **FR-003**: A resolved address MUST be subject to exactly the same safeguards as a typed one (HTTPS only, no embedded credentials, verified TLS, redirects never followed, token sent only to that host).
- **FR-004**: The Hub MUST NOT store, receive or log OpenShift addresses resolved on an Agent.

**Configuration**

- **FR-005**: An Agent-run OpenShift importer configuration MUST be able to carry a target ID in place of a typed address; exactly one of the two remains required (spec 104's either/or rule applies to both executors).
- **FR-006**: The Hub MUST validate only the shape of an Agent-run target ID at save time; it MUST NOT claim the ID exists on the Agent.
- **FR-007**: Existing configurations (Hub-run or Agent-run, typed address or target) MUST remain valid and unchanged; no data migration occurs.
- **FR-008**: The credential test for an Agent-run configuration MUST resolve a target ID on the Agent exactly as a run does, before testing the stored credentials.
- **FR-009**: An Agent that cannot honor a target-bearing OpenShift job (older version) MUST refuse it with a clear incompatibility outcome; it MUST NOT fall back or ignore the ID.

**Mandatory-target policy**

- **FR-010**: With the policy on, creating or updating an Agent-run OpenShift configuration so its connection is a typed address MUST be refused with the existing "target required" outcome; a target ID MUST be accepted.
- **FR-011**: Existing Agent-run typed-address configurations MUST NOT be blocked from running and MUST remain editable for non-connection fields (same grandfathering as spec 105); switching executor MUST be evaluated as a new connection.
- **FR-012**: Non-compliant configurations (Hub-run or Agent-run, typed address, policy on) MUST be flagged in the importer list/detail and counted next to the setting; the count is derived, not stored.
- **FR-013**: The audit entry for a policy change MUST continue to record the non-compliant count, now covering Agent-run configurations.

**Form, docs, contract**

- **FR-014**: The importer form MUST offer a target ID entry when an Agent is selected, apply the policy explanation, and describe that the ID refers to the Agent's own registry.
- **FR-015**: The API contract, the OpenShift importer guide (Agent registry provisioning, ID immutability, conversion path), deployment/credentials guidance, ADR amendments with back-pointers (ADR-138 Amendment 11, ADR-116, ADR-122 as applicable) and the roadmap MUST be updated in the same change.

### Key Entities

- **Agent-local OpenShift target registry**: a read-only allowlist of target ID → non-secret access-route profile, provisioned with the Agent; never stored by the Hub.
- **OpenShift importer configuration**: gains the ability to carry a target ID for Agent-run executions; otherwise unchanged.
- **Non-compliant configuration**: derived view — a typed-address OpenShift configuration (either executor) while the policy is on.
- **Target resolution outcome**: the controlled, non-secret failure reason for a missing/unprovisioned registry or an ID not allowlisted.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: An operator can provision an Agent registry from the guide and complete a successful Agent-run import by target ID in under 10 minutes.
- **SC-002**: With the policy on, 100% of attempts to save an OpenShift configuration (either executor) with a typed address are refused, and 100% of saves selecting a target ID are accepted.
- **SC-003**: 100% of unknown-ID, missing-registry and malformed-registry cases end in a specific non-secret failure with 0 Agent crashes and 0 assets retired.
- **SC-004**: 0 resolved OpenShift addresses from Agent registries appear in Hub storage, logs or API responses.
- **SC-005**: Converting an Agent-run configuration from a typed address to a target for the same cluster yields 0 duplicate Sources and 0 retired Components.
- **SC-006**: With no Agent registry and the policy off, existing OpenShift importer, Agent and target suites pass unchanged.

## Assumptions

- The Agent registry follows the existing per-importer convention (a read-only JSON file under the Agent's secrets directory, named for the importer) and the existing target-profile conventions from ADR-116/ADR-119/ADR-122; its profile content matches the Hub OpenShift target profile (address only — the ServiceAccount token and CA stay stored credentials).
- The existing target-resolution failure outcome and incompatibility handling in the Agent protocol are reused; a protocol version change is avoided unless planning proves it necessary.
- Agent-side IDs are free text because the Hub cannot enumerate an Agent's registry; no registry-sync, upload or discovery feature is added.
- Target consolidation (roadmap Next item 4), multi-cluster discovery and a stateless probe endpoint for OpenShift remain out of scope.
- No new permission is introduced; existing importer-configuration and settings permissions apply.
