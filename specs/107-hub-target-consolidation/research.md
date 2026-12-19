# Research: Hub Target Registry Generalisation

Ratified decisions: see ADR-139. Implementation-level choices below.

## R1 — Registry shape
- **Decision**: runtime registry in core (`registerHubTargetKind`), built-ins registered at module load; DB CHECK widening stays a per-kind migration (project rule: constraints from core constants, no native enums).
- **Rationale**: the fixture kind and real kinds register the same way; services read `getHubTargetKindSpec`.
- **Alternatives**: static tuple only (needs service edits per kind); DB-driven kinds (loses CHECK safety).

## R2 — Getting profile schemas to the UI
- **Decision**: new `GET /hub-targets/kinds` returning `{kind,label,importerName,capabilities,testRequiresConfig,profileSchema(JSON Schema)}`; the public importer manifest endpoint keeps stripping `targetProfileSchema`.
- **Rationale**: keeps the manifest contract unchanged and gives the UI everything per kind in one call.

## R3 — Alias route behavior preservation
- Docker detail returns `{ target }` (no `usage`); OpenShift detail returns `{ target, usage }`; Docker test input `configId` optional, OpenShift required; Docker has `/probe`. A route factory takes per-kind schemas and a flag for `usage`, so the aliases stay byte-identical while sharing handlers. The generic API returns `usage` on detail for all kinds and takes optional `configId` (service enforces `testRequiresConfig`).

## R4 — Generic save-time check
- Required keys = manifest `secrets` with `required: true` ∪ profile `*Key` string values. OpenShift: `token` (+ none from profile). Docker: manifest has no required secrets (credentials depend on transport), keys come from the profile `*Key` refs — same as `profileSecretKeys` today.
- **Docker scope check**: today `assertHubDockerConfig` throws `400 VALIDATION_FAILED` when `targetId` is not a string (Docker requires a target). The generic check keeps this for `targetRefOptional !== true` manifests and returns silently for an absent optional reference (OpenShift), matching both existing behaviors.

## R5 — Table rename mechanics
- `ALTER TABLE … RENAME TO` + `ALTER TABLE … RENAME CONSTRAINT` + `ALTER INDEX … RENAME TO`; no data movement, instant. Existing migrations 024/041 are historic and unchanged; `hub-targets-kind-migration.test.ts` keeps asserting 041's behavior against the then-name by running migrations up to 041.

## R6 — Frontend schema-driven form
- Reuse the JSON-Schema field mapping already used for importer `configSchema` forms; Docker's discriminated transport union is rendered by an override component (the current `docker-target-form.tsx`). Override registry keyed by kind.

## R7 — Fixture kind
- Backend: mock `importer-registry` manifests for a `TEST_FIXTURE` kind (as other tests mock `getImporter`), register the spec, widen the CHECK on the test DB in a helper. Frontend: register the spec and feed a fake `/hub-targets/kinds` response. Real importers are untouched.
