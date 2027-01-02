# Feature Specification: Remaining Role Gaps

**Feature Branch**: `bugfix/118-role-gaps`

**Created**: 2027-01-02

**Status**: Shipped

**Input**: Three role gaps found while building spec 117 and left out of its scope.

## Problem and Root Cause

| # | Symptom | Root cause |
| --- | --- | --- |
| 1 | Non-ADMIN users receive Import Agent names and credential labels | Run failure text quotes them and is returned unchanged to every role; agent names are joined into config, run and URL Check reads without looking at the caller's role |
| 2 | Importer screens request the ADMIN-only credential list for every role, and show errors or 403s | Pages call the credential, agent and target reads unconditionally |
| 3 | VIEWER (and EDITOR) are offered actions they cannot perform | Buttons and switches are rendered without a role check |

## Found by CI: Importers page crash

A run that is pending or running has no completion time. The card passed an
empty string as the date and the page threw, for every role. Already on `main`;
fixed here because the new role coverage hit it. The page MUST render while a
run is in progress.

## Reads that carried run error text or agent names

| Read | Carried | Non-ADMIN after this fix |
| --- | --- | --- |
| `GET /dashboard/summary` (`FAILED_RUN.detail`) | error text | general reason |
| `GET /importer-configs`, `/importer-configs/:id` | agent name and status | `agent: null` (`agentId`, `agentIncompatible` stay) |
| `GET /importer-configs/:id/runs` | `errorMessage`, `errorStack`, `agentName` | general reason, null, null |
| `GET /importer-configs/:configId/runs/:runId` | same | same |
| `.../runs/:runId/errors` | `errorMessage` | general reason |
| `.../runs/:runId/changes` (`errors` array) | `errorMessage` | general reason |
| `GET /importer-sources/:id/runs` | `errorMessage`, `errorStack` | general reason, null |
| `GET /components/:componentId/monitoring-setup` (and the setup returned by `PUT`) | `agentName` | null |
| `GET /components/:componentId/url-checks`, `/url-checks/:id`, `/url-checks/:id/metrics` | `agentName` | null |
| `PUT /components/:componentId/monitoring-setup` (error) | agent name in "has been revoked" | name omitted |
| `GET /audit/entities/import_agent/:id`, `/audit/entities/credential/:id` | names and labels in history entries | 403 |

## User Scenarios & Testing *(mandatory)*

### User Story 1 - No admin-only names for other roles (Priority: P1)

**Independent Test**: seed a failed run whose error text quotes an agent name and a credential label, then call every read above as each role.

**Acceptance Scenarios**:

1. **Given** a VIEWER or EDITOR, **When** they call any read above, **Then** neither name appears anywhere in the response.
2. **Given** an ADMIN, **Then** every response is unchanged.
3. **Given** a non-ADMIN and a failed run, **Then** the error text is a general reason chosen from the run's error type (for example "Credential problem"), and the error type itself is still returned.
4. **Given** a non-ADMIN and an agent-bound importer, **Then** the screen says it runs on an Import Agent (not on the Hub) without naming it.

### User Story 2 - Importer screens without admin reads (Priority: P2)

**Acceptance Scenarios**:

1. **Given** a non-ADMIN, **When** they open an importer's detail or run page, **Then** it renders, no credential or user-list request is sent and no credential line is shown.
2. **Given** a non-ADMIN, **When** they open the create, edit or Docker setup URL, **Then** they see the "not permitted" screen and no credential request is sent.
3. **Given** an ADMIN, **Then** these screens work as before.

### User Story 3 - Only offer permitted actions (Priority: P2)

Required roles come from the backend permission matrix.

| Action | Permission | Minimum role |
| --- | --- | --- |
| Add importer, Guided Docker setup, Configure, enable switch, Convert secrets | `importer:config:create` / `importer:config:update` | ADMIN |
| Run now | `importer:run:trigger` | EDITOR |
| Cancel run | `importer:run:cancel` | EDITOR |

**Acceptance Scenarios**:

1. **Given** a VIEWER, **When** they use the Importers page, detail page, run page or command menu, **Then** none of the actions above is offered, and a paused importer is still labelled as paused.
2. **Given** an EDITOR, **Then** Run now and Cancel run are offered and the ADMIN actions are not.
3. **Given** an ADMIN, **Then** all are offered.

## Requirements *(mandatory)*

- **FR-001**: The server MUST decide from the caller's role what error text and agent names are returned. It MUST NOT search or replace names inside free text.
- **FR-002**: For non-ADMIN callers, run and run-error text MUST be a fixed reason derived only from the error type; unknown types read "Import failed". Stack text MUST be null.
- **FR-003**: For non-ADMIN callers, agent records and names MUST be omitted.
- **FR-004**: The client MUST send ADMIN-only credential reads only for ADMIN.
- **FR-005**: The client MUST offer an action only to roles the permission matrix allows.
- **FR-006**: Stored data, audit records and ADMIN responses MUST NOT change.

## Success Criteria

- **SC-001**: Zero occurrences of a seeded agent name or credential label in any VIEWER or EDITOR response listed above.
- **SC-002**: Zero credential requests from importer screens for VIEWER and EDITOR.
- **SC-003**: Zero 403 responses caused by an offered action.

## Assumptions and Out of Scope

- Non-admins seeing a general reason instead of the detail was accepted by the user.
- Out of scope: the rest of the UX program; the `agent` label on the unauthenticated `/metrics` series; the raw user id shown as "triggered by" to roles that cannot read the user list.
