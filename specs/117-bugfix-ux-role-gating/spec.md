# Feature Specification: UX Role Gating and Catalog Read Defects

**Feature Branch**: `bugfix/116-ux-role-gating`

**Created**: 2027-01-02

**Status**: Shipped

**Input**: Spec 1 of the UX evolution program (ADR-142 to ADR-145): five
defects listed in `researches/ux_frontend_evolution_research.md` section 14.

## Problem and Root Cause

| # | Symptom | Root cause |
| --- | --- | --- |
| 1 | VIEWER and EDITOR see an error page on Importers | The list page always reads credentials (ADMIN-only) and treats the refusal as a page error |
| 2 | Non-ADMIN dashboards claim "No activity yet" | The ADMIN-only activity feed is requested for every role; a refusal, or any failure, renders as an empty list |
| 3 | Non-ADMIN users receive credential labels and Import Agent names | The dashboard summary is built without looking at the caller's role |
| 4 | A product's suggestions and their count can be incomplete | The product page loads the first 100 pending suggestions of the whole catalog and filters them in the browser |
| 5 | Product health can be grouped under the wrong environment | Health groups instances by the reported environment and ignores the manual override |

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Browse importers as VIEWER or EDITOR (Priority: P1)

**Independent Test**: sign in as each role, open Importers, and watch the requests sent.

**Acceptance Scenarios**:

1. **Given** a VIEWER or EDITOR and at least one importer configuration, **When** they open Importers, **Then** the list renders with no error and no credentials request is sent.
2. **Given** a non-ADMIN, **When** the cards render, **Then** they show no credential line (not "None", which would be false).
3. **Given** an ADMIN, **When** they open Importers, **Then** credential labels show as before, and a failed credentials read still shows the error state.

### User Story 2 - No admin-only data for other roles on the dashboard (Priority: P1)

**Independent Test**: seed an expiring credential and an offline agent with a bound configuration, then load the dashboard as each role.

**Acceptance Scenarios**:

1. **Given** a non-ADMIN, **When** the summary is read, **Then** it holds no credential-expiry or offline-agent item, no credential label, no agent name, and offline agents add nothing to the importer-issue count.
2. **Given** more than 20 attention candidates, **When** a non-ADMIN reads the summary, **Then** the admin-only items are removed before the cut, so the remaining items fill the 20 places.
3. **Given** a non-ADMIN, **When** they open the dashboard, **Then** no activity request is sent and no activity card is shown.
4. **Given** an ADMIN whose activity read fails, **When** the dashboard renders, **Then** the card shows an error with a retry, distinct from "No activity yet"; an empty feed still says "No activity yet".

### User Story 3 - Complete suggestions on a product (Priority: P2)

**Acceptance Scenarios**:

1. **Given** a product whose pending suggestion ranks below the first 100 of the catalog, **When** the product page opens, **Then** that suggestion is listed.
2. **Given** a product filter, **When** suggestions are listed, **Then** the total and page count describe only that product's suggestions.
3. **Given** an invalid product identifier, an unknown parameter, or a product filter on the dependency queue, **When** the list is requested, **Then** it is rejected as a validation error.

### User Story 4 - Health follows the effective environment (Priority: P2)

**Acceptance Scenarios**:

1. **Given** an instance reported as one environment with a manual override to another, **When** product health is derived, **Then** the instance counts under the override, in both the per-environment values and the production-first headline.
2. **Given** an instance with no override, **Then** its health result is unchanged.

### Edge Cases

- A product id that matches no product returns an empty page, not an error.
- The session role is not yet known: nothing admin-only is requested.
- Catalogs with environment overrides can see product health, and the dashboard's product-error items, change after the upgrade.

## Requirements *(mandatory)*

- **FR-001**: The importer list MUST send the credentials read only for ADMIN and MUST render for every role.
- **FR-002**: For non-ADMIN, importer cards MUST omit the credential line.
- **FR-003**: The dashboard MUST send the activity-feed read only for ADMIN and MUST NOT show the activity card to other roles.
- **FR-004**: An ADMIN activity read failure MUST be shown as an error, distinct from an empty feed.
- **FR-005**: The dashboard summary MUST omit credential-expiry and offline-agent items, and their share of any count, for non-ADMIN callers, before the 20-item cut (ADR-142 decision 5).
- **FR-006**: The suggestion list MUST accept an optional, strictly validated product filter applied before counting and pagination; it applies to the product-edge queue only.
- **FR-007**: The product page MUST request suggestions for its own product and MUST be able to show all of them.
- **FR-008**: Product health MUST group each instance by its effective environment, `environmentOverride ?? environment` (ADR-144 decision 1); the rest of the ADR-112 formula is unchanged.
- **FR-009**: The API description, generated API docs, user docs, roadmap and a `componode` changeset MUST ship with the change.

## Success Criteria *(mandatory)*

- **SC-001**: All three roles open Importers and the dashboard with zero refused (403) requests from those pages' own data reads covered here.
- **SC-002**: A non-ADMIN dashboard response contains zero credential-expiry and offline-agent items, and so none of their labels or names.
- **SC-003**: A product with suggestions beyond the catalog's first 100 shows 100% of them.
- **SC-004**: Every instance is counted in exactly the environment the rest of the product shows for it.

## Assumptions

- Only the five listed defects are in scope. The dashboard redesign, attention worklist, population changes, map, navigation and tags belong to later specs.
- Failed-run error text, which every role can already read on the run itself, can quote an agent name or credential label. It is unchanged and reported as a follow-up.
- The other admin-only reads on importer detail, create, edit and guided-setup screens are out of scope and are reported as follow-ups.
