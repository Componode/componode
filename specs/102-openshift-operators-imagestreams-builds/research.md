# Research: OpenShift Operators, ImageStreams and BuildConfigs

## R1 Categories and resource types
**Decision**: Operator → `CONTAINER_ORCHESTRATION`/`Operator`; ImageStream → `PACKAGE_REGISTRY`/`ImageStream`; BuildConfig → `JOB`/`BuildConfig`.
**Rationale**: no new categories (constitution III). Operators manage orchestrated platform software; an ImageStream is a registry-like set of tracked image tags; builds are ad-hoc batch executions and BuildConfig is their definition (no CI category exists).
**Alternatives**: new `BUILD`/`OPERATOR` categories (taxonomy change, ADR + UI work); `IAC` for BuildConfig (rejected: it provisions nothing).

## R2 Operator identity and scope
**Decision**: One Operator per Subscription, `Operator/{package}@{namespace}`; CSV supplies version/phase. Subscriptions are exempt from the default system-Project exclusion (OLM installs into `openshift-operators`), still subject to explicit include/exclude.
**Rationale**: CSV copies appear in every namespace for AllNamespaces operators; Subscription is the administrative declaration and is unique. Version is not in identity so upgrades keep one component.
**Alternatives**: one per CSV (duplicates, churn on upgrade); respecting system filter (would hide nearly every operator).

## R3 Relationship carrier
**Decision**: Reuse ADR-133 declared edges (`DEPENDS_ON`) under existing `importDeclaredEdges` consent; always also record facts in `details`. No SOURCES_FROM/EXPOSES.
**Rationale**: `SOURCES_FROM` needs a repository component in the same run, which this importer never yields (target dropped silently); observed topology (ADR-136) is instance-scoped infrastructure placement, not a fit. Edges are unreviewed, so they need the user's existing consent.
**Alternatives**: new relation types (core + backend + UI change, out of scope); observed topology (wrong semantics).

## R4 Workload relationship authority
T001 finding: the backend edge pass (`importer-edge-pass.ts`) is **run-wide** — it collects every yielded asset's `relationships[]` and retires this Source's importer edges absent from the run's declared set; presence on one asset is not an authority signal, and self edges and unresolved targets are dropped silently. There is no cycle check. **Decision**: append the new edges to the workload's existing `relationships` (SBOM edges) when `importDeclaredEdges` is on; an edge whose evidence is not found in a run (for example pods unreadable) is retired by that completed run. Workload-to-ImageStream matching is limited to ImageStreams of the same Project (Projects stream sequentially; a run-wide index would make results order-dependent).

## R5 Failure policy
Follows ADR-138 Amendment 1: OLM/image/build groups are `optionalGroup` (404 empty + marker); 403 or incomplete list fails the run. Image digest ambiguity or missing target omits only that edge.

## R6 Editing `importer.ts`
Contains non-UTF-8 bytes (spec 101 R6); edit byte-safely (Edit tool on exact ASCII anchors, no whole-file rewrite), verify with `git diff --stat`.

## R7 RBAC test
`rbac-coverage.test.ts` lists `imagestreams`, `buildconfigs`, `builds` as SENSITIVE (must never be granted). Update: with the opt-in on, `imagestreams`, `buildconfigs` (plus `operators.coreos.com` subscriptions/clusterserviceversions) are required; `builds`, `imagestreamtags`, secrets/configmaps remain forbidden.

## R8 Secret exposure
BuildConfig webhook triggers carry `secret`/`secretReference`; sources carry `sourceSecret`; strategies carry `pullSecret`/`env`. Mapping is allowlist-only; a redaction test seeds each field with a canary and asserts it appears nowhere in yielded assets or logs.
