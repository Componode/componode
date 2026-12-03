# Bugfix Specification: Documentation version footer

**Feature Branch**: `bugfix/090-docs-version-footer`

**Created**: 2026-12-03

**Status**: Shipped

**Input**: User description: "Implement the reviewed approach to add the application version to the documentation footer for the GitHub Pages workflow because the production and development documentation do not identify the version they document."

## Problem and Root Cause

Readers cannot tell which application release the production documentation describes, nor which trunk revision the development documentation describes. Both published documentation tracks currently render the same unversioned footer.

The root cause is that the documentation publishing process does not pass track-specific release/source identity into the documentation build, and the documentation site does not render such identity in its footer area. Because the production and development tracks are built independently, a single undifferentiated value would be incorrect.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Production readers identify the released version (Priority: P1)

A reader of production documentation can immediately tell which released application version the documentation describes before relying on installation, deployment, or operational instructions.

**Why this priority**: Production documentation is the operator-facing contract for the released application. Ambiguity can lead users to apply instructions from the wrong release.

**Independent Test**: Open the production documentation landing page and representative nested documentation pages; verify that the released application version and release source identity are visible in the footer area.

**Acceptance Scenarios**:

1. **Given** production documentation built from release version 1.1.0, **When** a reader opens the landing page, **Then** the footer visibly identifies the documentation as production documentation for application version 1.1.0 and release source v1.1.0.
2. **Given** production documentation built from release version 1.1.0, **When** a reader opens a nested documentation page, **Then** the same version identity remains visible in the page footer area.
3. **Given** a later release, **When** production documentation is republished, **Then** the footer reflects the later released version without manual documentation edits.

---

### User Story 2 - Development readers identify trunk provenance (Priority: P1)

A reader of development documentation can tell that it documents the current development line, including both the declared application version and the exact source revision represented by the documentation.

**Why this priority**: Development documentation can differ from the latest release even when the declared package version has not yet changed. Exact provenance prevents readers from mistaking trunk documentation for release documentation.

**Independent Test**: Open the development documentation landing page and representative nested documentation pages; verify that the development track, declared application version, and exact source revision are visible in the footer area.

**Acceptance Scenarios**:

1. **Given** development documentation built from the trunk at revision abc1234 with declared version 1.1.0, **When** a reader opens the landing page, **Then** the footer visibly identifies it as development documentation for declared version 1.1.0 at trunk revision abc1234.
2. **Given** development documentation built from the trunk, **When** a reader opens a nested documentation page, **Then** the same development provenance remains visible in the page footer area.
3. **Given** two development builds from different trunk revisions with the same declared version, **When** their footers are compared, **Then** their source revisions are distinguishable.

---

### User Story 3 - Maintainers detect inconsistent release metadata (Priority: P2)

A maintainer can trust that production documentation is not published with a release version that contradicts its release source, and local documentation builds remain honestly labeled when no publishing metadata exists.

**Why this priority**: Version identity is only useful if it cannot silently become wrong. Fail-closed validation prevents documentation from misrepresenting a release, while local fallback behavior keeps contributor builds understandable.

**Independent Test**: Exercise the publication validation with consistent and inconsistent release metadata, and run a local documentation build without publishing metadata; verify fail-closed production validation and an explicit local-build label.

**Acceptance Scenarios**:

1. **Given** a production release source whose declared application version matches the release version, **When** documentation is built, **Then** publication validation passes.
2. **Given** a production release source whose declared application version does not match the release version, **When** documentation is built, **Then** publication validation fails before deployment.
3. **Given** a local documentation build with no publishing metadata, **When** a reader opens the result, **Then** it is explicitly identified as a local build rather than production or development publication.

---

### Edge Cases

- A release-tag-triggered publication rebuilds both tracks: each track still uses identity from its own source rather than the triggering ref.
- The trunk declared version equals the latest released version while trunk contains later unreleased changes: development documentation remains distinguishable through its exact source revision.
- A patch release is published from an older release line: production documentation uses the version declared by that release source rather than assuming the highest development version.
- Publishing metadata is absent locally: the documentation renders an explicit local-build fallback rather than blank or misleading production identity.
- Version or revision metadata contains unexpected formatting: validation rejects invalid production metadata before deployment rather than rendering misleading text.
- No secrets or credentials are exposed through public documentation metadata.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Production documentation MUST visibly identify the released application version it documents on the landing page and on documentation pages using the standard documentation layout.
- **FR-002**: Production documentation MUST visibly identify its immutable release source alongside the application version.
- **FR-003**: Development documentation MUST visibly identify itself as development documentation on the landing page and on documentation pages using the standard documentation layout.
- **FR-004**: Development documentation MUST visibly identify both the declared application version and the exact source revision represented by the build.
- **FR-005**: Production and development documentation MUST derive their displayed identity independently from their own respective sources, even when both are published in the same combined documentation update.
- **FR-006**: Publication MUST fail before deployment when the production release source's declared application version does not match the release version being documented.
- **FR-007**: Production version and release-source metadata MUST conform to the stable release format before it is rendered; invalid metadata MUST fail validation rather than be displayed.
- **FR-008**: Local documentation builds without publishing metadata MUST render an explicit local-build identity instead of blank, production, or development publication identity.
- **FR-009**: Displayed version/source metadata MUST be generated at publication time and MUST NOT require manual edits to documentation content for each release or trunk commit.
- **FR-010**: Version metadata rendering MUST NOT expose secrets, credentials, tokens, or sensitive workflow internals.
- **FR-011**: The fix MUST NOT change application runtime behavior, public application APIs, importer behavior, or documentation content semantics outside the footer/build-identity presentation.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 100% of sampled production landing and nested documentation pages visibly display the correct released application version and release source.
- **SC-002**: 100% of sampled development landing and nested documentation pages visibly display the development track, declared application version, and exact source revision.
- **SC-003**: In validation testing, 100% of intentional production version/source mismatches are rejected before deployment.
- **SC-004**: Two development documentation builds with different source revisions but the same declared version are distinguishable in 100% of sampled comparisons.
- **SC-005**: A local documentation build without publishing metadata displays an explicit local-build identity on 100% of sampled pages.

## Assumptions

- Readers need enough identity to distinguish release documentation from trunk documentation; they do not need full build logs or deployment identifiers in the footer.
- The root application version is the canonical application version for documentation identity.
- Exact source revision means the source checkout revision used to build the development documentation, not necessarily the workflow trigger revision.
- Plain text identity is sufficient; hyperlinks to the release or commit are optional convenience, not required user value.
- The existing dual-track documentation publishing model remains unchanged.
