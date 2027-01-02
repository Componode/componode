# Hub target consolidation — near-duplicate code inventory

> **Research tracking**
> - **Status:** `implemented`
> - **Grilling:** `complete`
> - **Decisions:** `ADR-139`
> - **Implementation:** `specs/107-hub-target-consolidation`
> - **Refreshed by:** none
> - **Superseded by:** none
> - **Next action:** `none`
> - **Last reviewed:** 2027-01-02
> - **Resolution:** The kind-generic Hub target registry shipped, so the duplication inventory is a historical justification rather than open work.

**Purpose**: record the duplication left in place by spec 104 (Hub-managed
OpenShift targets) so a follow-up spec can be grilled and scoped once the
OpenShift specs are finished.
**Scope**: informative only — no code change, no ADR amendment. Where a finding
conflicts with a ratified ADR it must be raised during the grilling, not
silently applied.
**Origin**: spec 104 code review (research.md R11) and the Standards-axis
smell report. The follow-up was later grilled, ratified in ADR-139, and shipped
in spec 107.

## Why it exists

Spec 104 mirrored the Docker target precedent (spec 068) for OpenShift to keep
`/docker-targets` unchanged (SC-006). Only the backend service was parameterised
by kind (`hub-target-service.ts`); the surrounding layers are per-kind copies.

## Inventory

| Layer | Docker | OpenShift | Notes |
| --- | --- | --- | --- |
| Core schemas | `schemas/docker-target.ts` | `schemas/openshift-target.ts` | create/update/test/list schemas differ only in profile and test input; `hubTargetIdSchema` is already shared |
| Routes | `routes/docker-targets.ts` | `routes/openshift-targets.ts` | same verbs and permissions; Docker also has `POST /probe`; `routes/hub-targets.ts` is the combined read-only list |
| Service facades | `docker-target-service.ts` | `openshift-target-service.ts` | thin delegates to `hub-target-service.ts`; Docker keeps `resolveHubTargetProfile(targetId, executor, kind)` argument order so existing module mocks keep working |
| Config assertions | `assertHubDockerConfig` | `assertHubOpenshiftConfig` | per-kind save-time checks over `assertCredentialKeys` |
| Frontend hooks | `hooks/docker-targets.ts` | `hooks/openshift-targets.ts` | identical list/get/create/update/enable/disable/delete shape; `hooks/hub-targets.ts` is the combined list |
| Frontend pages | `app/docker-targets/{index,new,$id}.tsx` | `app/openshift-targets/{index,new,$id}.tsx` | near-copies; `app/targets/index.tsx` is the combined list |
| Frontend form | `docker-target-form.tsx` | `openshift-target-form.tsx` | kind-specific profile fields |
| Importer form | `targetKind === "OPENSHIFT"` branches and `TARGET_ALTERNATIVE_KEY` | | a manifest-driven value (alternative key, label) would remove the special cases |
| Audit | `docker_target` | `openshift_target` | one entity type per kind; `audit-query-service.ts` falls through |
| OpenAPI | `/docker-targets*` | `/openshift-targets*` | per-kind operations plus `/hub-targets` |

## Candidate directions (to grill, not decided)

- Per-kind route/hook/page generators or one kind-parameterised route/page set
  behind the existing URLs (URLs must stay stable — SC-006 style regression).
- A single `/hub-targets` management API with per-kind profile validation,
  keeping `/docker-targets` and `/openshift-targets` as deprecated aliases.
- Manifest-declared target metadata (`targetAlternativeKey`, label) so a third
  kind needs no importer-form or service edits.
- Rename `docker_targets` to a neutral table name (migration + `DB` type +
  generated docs impact) — rejected in spec 104 for blast radius; reconsider.

## Open questions for the grilling

1. Are `/docker-targets` and `/openshift-targets` public contracts that must be
   kept (OpenAPI consumers) or can they be folded into `/hub-targets`?
2. Is a third Hub target kind actually planned? If not, is the duplication
   cheaper to keep than to abstract?
3. Should the table rename ride along, or stay a separate migration spec?
4. Which ADRs need amendments (ADR-122, ADR-104 route-contract rules)?
