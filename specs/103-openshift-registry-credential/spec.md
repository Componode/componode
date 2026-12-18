# Feature Specification: OpenShift Registry Credential for Private-Registry SBOMs

**Feature Branch**: `103-openshift-registry-credential`

**Created**: 2026-12-18

**Status**: Shipped

**Input**: User description: "The remaining OpenShift follow-ups listed in docs/roadmap.md — first: an explicit, user-supplied registry credential so the OpenShift importer's pod-image SBOMs work for private registries and the OpenShift internal registry (ADR-138 Amendment 3 item 5). Hub-managed OpenShift targets remain a separate follow-up spec."

## Overview

With `includePodImageSbom` on, the OpenShift importer reads each running image's SBOM attestation from its registry. Today it does so **anonymously** (ADR-138 Amendment 3 item 5): an image in a private registry — including the OpenShift internal registry, which requires authentication on most clusters — contributes nothing and a capability marker says why. For many real clusters that means most workloads have no bill of materials.

This feature lets an administrator supply **one explicit registry credential** (a username and a secret/token) and **the exact registry hosts it may be used with**. The importer then authenticates to those hosts — and only those hosts — when reading SBOM attestations. Nothing is ever read from the cluster (pull Secrets, ServiceAccount `imagePullSecrets`) and the importer's own ServiceAccount token is still never sent to a registry. Registries that are not listed stay anonymous exactly as today.

Hub-managed OpenShift targets are a separate roadmap spec and out of scope.

## Clarifications

### Session 2026-12-18

- Q: Which OpenShift follow-up does this run deliver? → A: The explicit registry credential (the other remaining follow-up, Hub-managed targets, stays on the roadmap).
- Q: One credential or several? → A: One credential (username + secret) applied to an explicit list of registry hosts. Per-host credentials are a possible later extension.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - SBOMs from a private registry (Priority: P1)

An administrator whose workloads run images from a private registry (for example `registry.example.com`) supplies a pull credential and lists that registry host. After the next run, those workloads' bills of materials appear.

**Why this priority**: This is the whole point of the feature; without it, private-registry workloads have no inventory.

**Independent Test**: Run importer fixtures with a registry fake that answers `401` with a Bearer or Basic challenge unless the expected credential is presented; assert the workload gets `bomEntries` with the credential and a degraded marker without it.

**Acceptance Scenarios**:

1. **Given** `includePodImageSbom` on, a credential and `registry.example.com` in the credential hosts, **When** the run reads an image from that registry, **Then** the registry's authentication challenge is answered with the credential and the SBOM is attached.
2. **Given** the same configuration, **When** a workload's image is on a host that is not listed, **Then** the credential is never sent and the image is read anonymously as before.
3. **Given** a registry whose token service is on a different host than the registry, **When** the registry is listed, **Then** the credential is sent only to the token service that the listed registry's own challenge names, over HTTPS.
4. **Given** the credential is wrong or lacks pull permission, **When** the run reads that registry, **Then** the run still completes, the affected workloads omit `bomEntries` (prior data kept), and the workload and Cluster markers say authentication failed — without naming the credential.

---

### User Story 2 - The OpenShift internal registry (Priority: P1)

An administrator pulls SBOMs for images stored in the OpenShift internal registry by using a ServiceAccount token (with an image-puller role) as the credential secret, and lists the internal registry host.

**Why this priority**: The internal registry is the most common private registry on OpenShift and requires authentication on nearly every cluster.

**Independent Test**: Fixture registry on `image-registry.openshift-image-registry.svc:5000` accepting Basic credentials (any username, token as password); assert SBOMs attach when listed and degrade when not.

**Acceptance Scenarios**:

1. **Given** the internal registry host in the credential hosts and a token credential, **When** the run reads an internal-registry image, **Then** the SBOM is attached.
2. **Given** the guide, **When** an administrator follows its setup steps, **Then** it shows how to create a dedicated read-only ServiceAccount for registry pulls in OpenShift and where to put its token, and states that the importer's own ServiceAccount token is not reused.

---

### User Story 3 - The credential is safe by construction (Priority: P1)

An administrator can trust that the credential cannot leak to a registry a workload author chose, is never logged or returned, and is write-only.

**Why this priority**: Registry hosts come from image references that workload authors control (ADR-138 Amendment 3 item 7); sending a credential to them would be a credential-exfiltration path.

**Independent Test**: Fixtures with an image on an unlisted attacker host that answers `401`; a listed host whose token realm points elsewhere over HTTP or to a userinfo URL; a redirect; canary secret values scanned across assets, markers, logs and error messages.

**Acceptance Scenarios**:

1. **Given** an image reference naming an unlisted host, **When** that host challenges for credentials, **Then** no credential is sent and the image degrades as today.
2. **Given** a listed host whose challenge names a token realm that is not `https`, carries userinfo, or the host redirects, **When** the importer follows the challenge, **Then** the credential is not sent and the request fails closed.
3. **Given** a run, **When** assets, capability markers, logs and error messages are inspected, **Then** neither the username nor the secret appears anywhere.
4. **Given** the saved integration, **When** the credential is read back through the API or UI, **Then** the secret is not returned (write-only, ADR-107).
5. **Given** a credential supplied without any host, or hosts without a credential, **When** the run starts, **Then** the credential is never used and the Cluster's `podImageSbom` marker states the configuration is incomplete; the run does not fail.

---

### User Story 4 - Existing runs and other importers are unaffected (Priority: P2)

Administrators who supply no credential see exactly today's behaviour, and the Docker and Kubernetes importers that share the registry resolver are unchanged.

**Why this priority**: Additive change to shared code must not alter anonymous behaviour elsewhere.

**Independent Test**: Run existing anonymous fixtures and the Docker/Kubernetes SBOM suites unchanged; run option-off fixtures.

**Acceptance Scenarios**:

1. **Given** no credential, **When** any run executes, **Then** requests and output are identical to the previous version.
2. **Given** the Docker and Kubernetes importers, **When** their SBOM suites run, **Then** they pass unchanged.
3. **Given** `includePodImageSbom` off, **When** a credential is saved anyway, **Then** no registry request is made.

### Edge Cases

- Docker Hub images (`docker.io`) are listed explicitly like any other host; Hub's hard-coded auth realm is honoured only when `docker.io` is listed.
- A host listed with a port (`registry.example.com:5000`) matches only that port; a bare host matches the default HTTPS port only.
- Host matching is exact and case-insensitive; no wildcards or suffix matching.
- A credential limited to some repositories simply fails for others; those images degrade with the authentication marker.
- A registry that answers a Basic challenge directly (no token service) is authenticated with Basic over HTTPS only.
- Hosts that are IP literals or `localhost` are accepted only if listed (in-cluster registries live on private addresses); the importer adds no private-address blocklist (ADR-138 Amendment 3 item 7, ADR-106 residual).
- At most 500 distinct images per run is unchanged.

## Requirements *(mandatory)*

### Functional Requirements

#### Configuration and credential

- **FR-001**: The importer MUST accept an optional registry username and secret as integration secrets, and an optional list of registry hosts the credential may be used with. Existing configurations remain valid without migration.
- **FR-002**: The username and secret MUST be both present or both absent (enforced by the credential Test action; because manifest secrets cannot express co-requirement, a half-configured pair degrades at run time under FR-009 instead of blocking save); the hosts list is bounded (at most 20 entries, each a bare host or `host:port`, no scheme, path, userinfo or wildcard).
- **FR-003**: The secret MUST be stored and handled as an integration secret: write-only over the API, encrypted at rest, never returned, logged or placed in any asset, marker or error message (ADR-090, ADR-107).
- **FR-004**: With `includePodImageSbom` off, the credential and hosts MUST be ignored and no registry request made.

#### Authentication behaviour

- **FR-005**: The credential MUST be used only for requests to a listed registry host and, for Bearer challenges, only to the token realm named by that listed host's own challenge, and only when the realm is an `https` URL without userinfo. For Basic challenges it MUST be sent only to the listed host over `https`.
- **FR-006**: The credential MUST never be sent to an unlisted host, to a redirect target (redirects are still not followed), or over plain HTTP; the ServiceAccount token the importer uses for the cluster API MUST never be sent to any registry.
- **FR-007**: Matching MUST be exact (case-insensitive host, exact port semantics) with no wildcard or suffix matching.
- **FR-008**: Authentication failure (`401`/`403` after presenting the credential) MUST NOT fail the run or retire data: the affected workloads omit `bomEntries`/`relationships` (prior rows kept) and carry a `bomInventory` marker whose message says registry authentication failed for the host, never the username or secret; the Cluster carries the worst `podImageSbom` marker.
- **FR-009**: A credential without hosts, or hosts without a credential, MUST be ignored and reported via the Cluster `podImageSbom` marker; it MUST NOT fail the run.
- **FR-010**: Registries not listed MUST behave exactly as today (anonymous pull; degraded marker when authentication is required).

#### Shared resolver and surfaces

- **FR-011**: The shared registry resolver MUST gain the credential capability as an additive, optional input; behaviour without it MUST be unchanged for the Docker, Kubernetes and OpenShift importers.
- **FR-012**: The per-request timeout, response size cap, no-redirect rule, HTTPS-only token realm and per-host token scoping from ADR-138 Amendment 3 item 7 MUST continue to apply with a credential.
- **FR-013**: The importer's manifest and importer version MUST advance; `docs/importers/openshift.md` (including a setup section for creating a dedicated read-only registry ServiceAccount and token in OpenShift, listing the exact fields, and common failures), the generated importer docs, ADR-138 (new amendment amending Amendment 3 items 1 and 5), and the roadmap MUST be updated in the same change.
- **FR-014**: No backend schema, endpoint or frontend source change is introduced unless the plan finds the manifest-driven integration form cannot carry the new secret and host-list fields, in which case that is ratified in the plan.
- **FR-015**: The existing ClusterRole is unchanged; the credential is a registry credential, not a cluster permission.

### Key Entities

- **Registry credential**: one username and secret held as integration secrets, scoped to an explicit host list.
- **Registry host list**: exact hosts (optional port) the credential may be presented to.
- **Image SBOM read**: the existing per-image attestation fetch, now optionally authenticated.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: With a valid credential and the registry listed, 100% of images in that registry that publish an SBOM attestation produce a bill of materials on their workloads in a single run.
- **SC-002**: Across hostile fixtures (unlisted host, http realm, userinfo realm, redirect, wrong port), 0 requests carry the credential to anything but a listed host or its https-named token realm.
- **SC-003**: Across all fixtures, the username and secret appear in 0 assets, markers, log lines, error messages or API read-backs.
- **SC-004**: With no credential configured, output and requests are byte-for-byte identical to the previous version, and the Docker and Kubernetes SBOM suites pass unchanged.
- **SC-005**: An administrator can set up a private-registry or internal-registry credential from the importer guide alone, without reading source or ADRs.
- **SC-006**: An authentication failure never fails a run or retires data.

## Assumptions

- One credential is sufficient for v1; a per-host credential map is a later extension.
- The internal registry accepts a ServiceAccount token as the Basic/token-exchange password with an arbitrary username; the guide documents the role needed to pull.
- The importer does not discover registry hosts or credentials from the cluster; the administrator lists them.
- Credential rotation is a normal update of the stored secret; no new rotation feature is added.
- Hub-managed OpenShift targets remain a separate roadmap spec and out of scope.
