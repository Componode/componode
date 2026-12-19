# Feature Specification: Hub Target Registry Generalisation

**Feature Branch**: `107-hub-target-consolidation`

**Created**: 2026-12-19

**Status**: Shipped

**Input**: User description: "Hub target consolidation (ADR-139, researches/hub-target-consolidation_research.md): generalise the Hub-managed target registry so new kinds (Proxmox, VMware, ...) need only a core kind-registry entry, an importer manifest and a CHECK-widening migration; canonical `/hub-targets` management API with permanent `/docker-targets*` and `/openshift-targets*` aliases; table renamed `hub_targets`; schema-driven target forms; manifest-declared typed alternative; one generic save-time check; generic `/targets` admin UI; test-only fixture kind as proof."

## Context

Administrators register trusted access routes ("targets") for importers that
run on the Hub. Docker targets arrived first (spec 063/068) and OpenShift
targets followed (spec 104) by copying the Docker layers. Only the backend
service is shared; the routes, schemas, admin pages, forms, save-time checks and
the importer form's special cases exist once per kind, and the database table is
still named for Docker. Proxmox, VMware and other kinds are planned, so each
would add another copy. The design is ratified in
[ADR-139](../../researches/adrs/ADR-139-hub-target-registry-generalisation.md);
this feature delivers it.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Existing target workflows keep working unchanged (Priority: P1)

Administrators and any scripts that manage Docker or OpenShift targets through
the existing per-kind addresses see exactly the same behavior, data and
permissions as before, including the Docker pre-save probe, even though the
implementation underneath is shared and the stored table has a new name.

**Why this priority**: The change is a refactor of live functionality; breaking
existing callers or losing data would outweigh every benefit.

**Independent Test**: Run the existing Docker and OpenShift target suites
(API, UI and end-to-end) against the changed code and confirm the same results;
upgrade a database holding Docker and OpenShift targets and confirm every
target, its usage by importer configurations and its audit history survive.

**Acceptance Scenarios**:

1. **Given** existing Docker and OpenShift targets, **When** the upgrade runs, **Then** every target keeps its ID, label, profile, enabled state and timestamps, importer configurations still resolve them, and Activity history is intact.
2. **Given** a caller of the per-kind addresses (create, list, read, edit, enable, disable, test, delete, and the Docker pre-save probe), **When** it calls them, **Then** requests, responses, error codes and permissions are identical to before.
3. **Given** the upgrade is reversed, **When** the previous release is restored, **Then** the data is intact under the old table name.
4. **Given** a Docker target and an OpenShift target, **When** either is listed through the other kind's per-kind address, **Then** it is not visible, as before.

---

### User Story 2 - One management API and one admin UI for every kind (Priority: P1)

An administrator creates, edits, enables, disables, tests and deletes targets
of any kind through a single address set and a single set of admin pages, and
picks the kind when creating. Existing per-kind page addresses still reach the
right place.

**Why this priority**: This is the capability that makes a third kind cheap and
removes the duplicated surface.

**Independent Test**: Create a target of each kind through the single address
set and the generic pages, run the full lifecycle, and confirm results match the
per-kind addresses; open an old per-kind page address and confirm it lands on
the generic page.

**Acceptance Scenarios**:

1. **Given** the generic management address, **When** an administrator creates a target with a kind and a profile valid for that kind, **Then** it is created and appears in the combined list and in that kind's per-kind list.
2. **Given** an invalid profile for the chosen kind, **When** creating, **Then** creation is refused with the same validation outcome the per-kind address gives.
3. **Given** the admin UI, **When** an administrator opens Targets, **Then** one list shows all kinds, filterable by kind, with one "New target" flow that asks for the kind first.
4. **Given** an old per-kind page address (for example the Docker targets list or a Docker target's detail), **When** it is opened, **Then** the user is taken to the equivalent generic page.
5. **Given** a non-administrator, **When** they try any target operation on either address set, **Then** it is refused exactly as before.
6. **Given** a kind that supports the pre-save probe, **When** an administrator probes a prospective profile through the generic address, **Then** it behaves as the Docker probe does today; **and** a kind without the capability refuses it with a clear error.

---

### User Story 3 - Adding a new kind needs no code outside the kind's own definition (Priority: P1)

A developer adds a new target kind by adding one registry entry, the importer's
manifest declarations and one migration that widens the stored kind check. The
generic API, admin pages, create/edit form, save-time credential check, audit,
list filters and importer form then work for it with no further code.

**Why this priority**: This is the stated purpose of the feature (Proxmox and
VMware are planned).

**Independent Test**: A test-only fixture kind, registered only in tests,
passes the whole lifecycle (create, list, read, edit, enable, disable, test,
delete, usage by an importer configuration, audit entries) through the generic
address set and the generated form, with no change to any production service,
route, page or form.

**Acceptance Scenarios**:

1. **Given** the fixture kind, **When** its full lifecycle runs through the generic API, **Then** every step succeeds and writes audit entries named for the kind.
2. **Given** the fixture kind's profile definition, **When** an administrator opens the generic create form, **Then** the fields are generated from that definition without any kind-specific page.
3. **Given** the fixture kind is selected by an importer configuration, **When** the configuration is saved, **Then** the generic save-time check enforces that the target exists, is enabled and is of the right kind, and that the linked stored credentials cover the importer's required secrets and the profile's key references.
4. **Given** a developer follows the "Adding a target kind" guide, **When** they add a kind, **Then** the guide lists exactly the registry entry, manifest declarations, migration and tests needed.

---

### User Story 4 - The importer form has no per-importer special cases (Priority: P2)

The importer configuration form decides whether to offer a "typed address
instead of a target" choice, and which field that is, from the importer's
manifest, and takes kind labels from the registry, so a new importer needs no
form change. Docker and OpenShift forms look and behave as before.

**Why this priority**: Removes the last hardcoded place a new kind would touch.

**Independent Test**: With a manifest that declares a typed alternative field,
the form offers it; with one that does not, it does not; OpenShift and Docker
screens are unchanged.

**Acceptance Scenarios**:

1. **Given** the OpenShift manifest, **When** the form is opened, **Then** the "Type the API address" choice and the `endpoint` field behave exactly as today.
2. **Given** a manifest declaring a different alternative field, **When** the form is opened, **Then** that field is offered instead, with no importer name referenced in the form.

---

### Edge Cases

- A target ID that exists for one kind is used when creating another kind: refused, because IDs stay unique across all kinds.
- A kind is declared in the registry but no migration has widened the stored kind check: creation fails with a controlled error and the test suite catches the mismatch before release.
- A kind is declared in the registry but its importer manifest lacks a profile definition: the kind cannot be created and a clear error names the missing definition; it never silently accepts any profile.
- An importer configuration selects a target of the wrong kind: refused as "not found", exactly as today.
- Historic Activity entries for Docker and OpenShift targets keep their original entity types and still display target names after the rename.
- A deep link or bookmark to an old per-kind admin page is opened while signed out: normal sign-in then redirect applies.
- The upgrade runs while target tests are in flight: the rename is instantaneous and metadata-only; in-flight tests are unaffected by it.

## Requirements *(mandatory)*

### Functional Requirements

**Behavior preservation**

- **FR-001**: The upgrade MUST preserve every target, its ID, label, description, profile, enabled state, timestamps and uniqueness, every importer configuration's reference to a target, and all Activity history; it MUST be reversible.
- **FR-002**: The existing per-kind management addresses (Docker and OpenShift: create, list, read, edit, enable, disable, test, delete; Docker pre-save probe) MUST remain, with identical requests, responses, error codes and permissions, and MUST NOT be removed or deprecated.
- **FR-003**: A target of one kind MUST remain invisible and unusable through the other kind's per-kind addresses and through importer selection of the other kind.
- **FR-004**: Permissions MUST be unchanged (the existing target permissions, administrators only), and target IDs MUST remain unique across all kinds.

**Kind registry and generic API**

- **FR-005**: A single registry MUST describe every target kind (name, label, owning importer, audit entity type, whether testing needs a selecting configuration, supported capabilities such as the pre-save probe), and the stored-kind constraint, the API, the admin UI and the importer form MUST derive from it.
- **FR-006**: A canonical management address set MUST serve every kind: create (kind plus a profile validated by that kind's definition), read, edit, enable, disable, test, delete, list (all kinds or one), and the pre-save probe for kinds that declare the capability.
- **FR-007**: Operations on a target MUST write the same kind of Activity entries as today, named for the target's kind (existing kinds keep their existing entry types; new kinds use `<kind>_target`); existing Activity rows MUST NOT be rewritten.
- **FR-008**: The generic API MUST be documented in the API contract and covered by the existing route-contract check, and the per-kind addresses MUST be documented as permanent aliases.

**Storage**

- **FR-009**: The stored table MUST be renamed to a kind-neutral name together with its constraints and indexes, via a reversible migration; every reference (types, services, generated schema documentation, architecture documentation, test coverage manifests) MUST use the new name.

**Admin UI and forms**

- **FR-010**: The generic Targets pages (list with kind filter, create with kind chooser, detail with enable/disable/test/delete/edit) MUST be the only implementation of target administration; the old per-kind page addresses MUST redirect to the equivalent generic page.
- **FR-011**: The create/edit form for a kind MUST be generated from the profile definition declared by the importer's manifest, with an optional per-kind override used by Docker for its transport variants; Docker and OpenShift forms MUST look and behave as before.
- **FR-012**: The importer form MUST take the typed-alternative field from an optional manifest declaration and kind labels from the registry; it MUST contain no importer names.

**Save-time checks and cleanup**

- **FR-013**: One generic check MUST replace the two per-kind save-time checks: the selected target exists, is enabled and is of the manifest's kind, and the linked stored credentials cover the manifest's required secrets plus the profile's key references; Docker and OpenShift outcomes MUST be unchanged.
- **FR-014**: The per-kind service wrappers MUST be removed, with tests that referred to them updated.

**Proof and documentation**

- **FR-015**: A test-only fixture kind MUST exercise the whole lifecycle through the generic API and generated form without any production code change, proving FR-005.
- **FR-016**: Documentation MUST be updated in the same change: ADR-139 referenced, an "Adding a target kind" developer guide, the user guides for targets, the API contract, schema and architecture documentation, the roadmap and a changeset; Playwright coverage MUST include the generic API, the generic pages, the redirects and the alias behavior.

### Key Entities

- **Target kind**: a registry entry (name, label, importer, audit type, test requirement, capabilities).
- **Hub target**: a registered, enabled-or-disabled access route of one kind with a kind-specific non-secret profile; unique ID across kinds.
- **Importer manifest declarations**: the kind, the profile definition, and the optional typed-alternative field.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: After upgrade, 100% of existing targets, configuration references and Activity entries are present and behave as before; the reverse migration restores the old state.
- **SC-002**: All existing Docker and OpenShift target tests (API, UI, end-to-end) pass with changes limited to updates that follow the removal of the wrappers, the table rename and the page redirects; no per-kind API behavior changes.
- **SC-003**: The fixture kind completes its full lifecycle through the generic API and generated form, with 0 production files changed beyond what a real new kind needs (a registry entry, manifest declarations, a migration).
- **SC-004**: The duplicated per-kind layers (per-kind routes' logic, wrappers, page sets, hooks, schemas, save-time checks, importer-form branches) are reduced to one shared implementation each; adding a kind touches no importer-form, service, route or page file.
- **SC-005**: An administrator can create a target of any kind from the generic page in the same number of steps as today plus the kind choice; old page bookmarks reach the right page in one redirect.
- **SC-006**: Every documented surface (API contract, schema docs, architecture docs, guides, roadmap, ADR back-pointers) is current, and the documentation drift checks pass.

## Assumptions

- Design decisions are fixed by ADR-139 (grilled and confirmed 2026-12-19): canonical generic API plus permanent aliases, core registry, generated forms with a Docker override, reversible rename, audit types not rewritten, manifest-declared alternative field, generic save-time check, wrappers removed, generic UI with redirects, fixture kind as proof.
- No real Proxmox or VMware importer ships here; the fixture kind exists only in tests.
- The rename and the code ship in the same release, so no dual-name compatibility window is needed.
- Existing per-kind API behavior is the compatibility contract; internal module structure may change.
- The generic list endpoint that already combines kinds stays, and its behavior is unchanged.
