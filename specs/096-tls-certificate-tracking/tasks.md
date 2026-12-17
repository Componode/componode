---

description: "Task list for TLS certificate tracking in Web/API importers"
---

# Tasks: TLS certificate tracking in Web/API importers

**Input**: `/specs/096-tls-certificate-tracking/` — plan.md, spec.md, research.md (R1–R11), data-model.md, contracts/, quickstart.md. Ratified in ADR-137.

**Tests**: REQUIRED (constitution VI test-first; AGENTS.md: every importer test exercises `validateDiscoveredAsset`; every spec ships Playwright coverage). Write each test, see it fail, then implement.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: different files, no dependency on an incomplete task
- Test locations follow the repo: `packages/<pkg>/test/...` (core: `packages/core/test/`, backend: `packages/backend/test/{unit,integration,contract}/`, importers: `packages/importer-*/test/`, frontend: `packages/frontend/src/test/unit/`, e2e: `playwright/tests/`)

## Phase 1: Setup

- [X] T001 Confirm branch `096-tls-certificate-tracking` is checked out and `.specify/feature.json` points at `specs/096-tls-certificate-tracking`; run `pnpm install` and a baseline `pnpm --filter @componode/core test` to record green state
- [X] T002 [P] Add a TLS fixture helper for tests (spins up a local `node:tls` server presenting a given PEM; generates self-signed certs via `node:crypto`/`X509Certificate` fixtures with controllable subject/SAN/issuer/dates) in `packages/core/test/helpers/tls-fixture.ts`

---

## Phase 2: Foundational (blocks all stories)

**⚠️ No story work starts until this phase is complete.**

- [X] T003 [P] Add constants `CERTIFICATE_CHANGE_CLASSIFICATIONS = ["RENEWED","ISSUER_CHANGED","IDENTITY_CHANGED","TLS_REMOVED"]` and `CERTIFICATE_RESOURCE_TYPE = "tls:certificate"` in `packages/core/src/constants/certificate.ts`, exported from `packages/core/src/constants/index.ts` and `packages/core/src/index.ts`
- [X] T004 [P] Write failing schema test: `trackTlsCertificate` is an optional boolean on `managedInstanceDefinitionSchema`; absent parses; unknown keys still rejected; collection scope accepts optional boolean `importDeclaredEdges` in `packages/core/test/contracts/collection-scope-tls.test.ts`
- [X] T005 Add `trackTlsCertificate: z.boolean().optional()` to `managedInstanceDefinitionSchema` and `importDeclaredEdges: z.boolean().optional()` to `collectionScopeSchema` in `packages/core/src/schemas/importer-config.ts` (`.strict()` retained; no scope migration)
- [X] T006 [P] Write failing unit tests for the pure classifier `classifyCertificateChange(previous, next)` — precedence `TLS_REMOVED` > `IDENTITY_CHANGED` (subject or sorted-SAN set differs) > `ISSUER_CHANGED` (issuer DN differs) > `RENEWED` — in `packages/core/test/monitoring/certificate-classify.test.ts`
- [X] T007 Implement `classifyCertificateChange` and the `CertificateSummary`/`CertificateObservation` types (`OBSERVED | TLS_ABSENT | UNAVAILABLE`, per data-model.md) in `packages/core/src/monitoring/certificate.ts`; export from `packages/core/src/index.ts`
- [X] T008 [P] Write failing test: `ImporterManifest.declaredEdgesDefault` — gate helper `isDeclaredEdgesEnabled(manifest, scope)` returns true when `scope[key] === true`, or when `declaredEdgesDefault` is true and `scope[key] !== false`; false when manifest has no key; existing docker/kubernetes behaviour unchanged — in `packages/core/test/importer-edge.test.ts`
- [X] T009 Add optional `declaredEdgesDefault?: boolean` to `ImporterManifest` and the `isDeclaredEdgesEnabled` helper in `packages/core/src/importer-registry.ts`; replace the inline `scope[edgesConfigKey] === true` check at `packages/backend/src/services/import-run-service.ts` (~line 1278) with it

**Checkpoint**: contracts, classifier, and gate ready.

---

## Phase 3: User Story 1 — Certificates appear in the catalog (P1) 🎯 MVP

**Goal**: every tracked HTTPS instance has a Certificate Component with details, and the endpoint Component depends on it.

**Independent Test**: one import run against a TLS fixture → Certificate Component exists with expected details; endpoint depends on it; `http://` and opted-out instances produce nothing.

### Tests (write first, must fail)

- [X] T010 [P] [US1] Helper tests for `fetchCertificate(url, signal)`: valid cert → `OBSERVED` with fingerprint/subject/issuer/SANs/serial/dates/key/sigalg and `trusted:true`; self-signed and expired → captured with `trusted:false` + `authorizationError`; `http:` URL → not attempted; URL rejected by `urlSafetyError` → not connected; refused/timeout/DNS → `UNAVAILABLE`; plain-HTTP server on 443-like port (non-TLS) → `TLS_ABSENT`; abort signal honoured — in `packages/core/test/monitoring/tls-certificate.test.ts` (uses T002)
- [X] T011 [P] [US1] Importer tests for web-url: tracked https instance yields extra asset (`category CERTIFICATE`, `resourceType tls:certificate`, `externalId <instanceKey>:tls`, `instances: []`), profile asset carries `relationships: [{type:"DEPENDS_ON", targetExternalId:"<instanceKey>:tls"}]`; `http://` and `trackTlsCertificate:false` yield none; UNAVAILABLE still yields the asset; every yielded asset passes `validateDiscoveredAsset` — in `packages/importer-web-url/test/tls.test.ts`
- [X] T012 [P] [US1] Same importer tests for api-url (provider `API_URL`) in `packages/importer-api-url/test/tls.test.ts`
- [X] T013 [P] [US1] Integration test: running a web-url config against the TLS fixture creates one `CERTIFICATE` Component with `details.certificate` populated and a `DEPENDS_ON` edge (provenance `IMPORTER`) from the profile Component; health of the endpoint product unchanged — in `packages/backend/test/integration/tls-certificate-import.test.ts`
- [X] T014 [P] [US1] Integration test: removing the instance or setting `trackTlsCertificate:false` on a completed run retires the Certificate Component via normal reconciliation (same file as T013, separate `describe`) — extend `packages/backend/test/integration/tls-certificate-import.test.ts`

### Implementation

- [X] T015 [US1] Implement `fetchCertificate(url, signal, timeoutMs = ENDPOINT_PROBE_TIMEOUT_MS)` in `packages/core/src/monitoring/tls-certificate.ts`: reject non-`https:` and `urlSafetyError` URLs first; `tls.connect({host, port, servername, rejectUnauthorized:false})`; read `getPeerX509Certificate()`/`getPeerCertificate(true)`; SHA-256 fingerprint via `X509Certificate`; populate `trusted`/`authorizationError`; leaf in full plus `issuerChain: [{subject, fingerprintSha256}]` only; always destroy the socket; map failures to `UNAVAILABLE`, non-TLS peer to `TLS_ABSENT`; export from `packages/core/src/index.ts`
- [X] T016 [US1] Add a shared builder `buildCertificateAsset({profileName, environment, instance, provider, observation})` returning a `DiscoveredAsset` (name `"<profile> — <environment> certificate"`, details `{endpoint:{instanceKey,url}, observation}`) plus `certificateExternalId(instanceKey)` in `packages/core/src/monitoring/certificate.ts`
- [X] T017 [P] [US1] web-url importer: for each instance where `trackTlsCertificate !== false` and URL is `https:`, call `fetchCertificate`, add `DEPENDS_ON` relationships on the profile asset, and yield certificate assets after the profile asset; validate with `validateDiscoveredAsset`; in `packages/importer-web-url/src/importer.ts`
- [X] T018 [P] [US1] api-url importer: same change in `packages/importer-api-url/src/importer.ts`
- [X] T019 [US1] Set `declaredEdgesConfigKey: "importDeclaredEdges"` and `declaredEdgesDefault: true` on both manifests WITHOUT changing `version` (stays `2.0.0`, deferred bump) in `packages/importer-web-url/src/manifest.ts` and `packages/importer-api-url/src/manifest.ts`; confirm both packages' config schemas accept the new fields (`packages/importer-*/src/config.ts`)
- [X] T020 [US1] Backend baseline path in `processAsset`: for `resourceType === "tls:certificate"` map the reported observation into stored `details` (`certificate`, `endpoint`, `observedAt`) on first sighting with no `changedAt` and no `entity_changes` change row (the existing `discovered` row still applies) in `packages/backend/src/services/import-run-service.ts`
- [X] T021 [US1] Verify detail/list/search pages tolerate a `CERTIFICATE` Component with zero `ComponentInstance` rows and render a Certificate panel (subject, issuer, SANs, dates, trusted badge, key) on component detail: add `packages/frontend/src/ux/components/components/certificate-panel.tsx` and mount it in the component detail view (locate under `packages/frontend/src/ux/app/`); unit test in `packages/frontend/src/test/unit/certificate-panel.test.tsx`

**Checkpoint**: US1 demonstrable via quickstart steps 1–2.

---

## Phase 4: User Story 2 — Unchanged certificates leave the record untouched (P1)

**Goal**: identical fingerprint → no change to the `components` row, no history, no attention; transient failures leave the record untouched.

**Independent Test**: run twice against an unchanged fixture; row is byte-identical; zero new `entity_changes`.

- [X] T022 [P] [US2] Integration tests in `packages/backend/test/integration/tls-certificate-unchanged.test.ts`: (a) second run with same fingerprint leaves `components` row (`updatedAt`, `details`) and `entity_changes` count identical, while source membership last-seen advances; (b) `UNAVAILABLE` observation leaves `details` untouched and the Component stays ACTIVE (not retired); (c) first sighting yields no `changedAt`; (d) ten consecutive unchanged runs (SC-002)
- [X] T023 [US2] In `processAsset` compare stored `details.certificate.fingerprintSha256` with the reported one: equal → skip the `components` UPDATE and `entity_changes`, still upsert the source membership (research R5); `UNAVAILABLE` → same skip; implement in `packages/backend/src/services/import-run-service.ts`
- [X] T024 [US2] Confirm `reconcileRetiredComponents` / `yieldedComponentIds` retention does not depend on `components.lastSeenInRunId` for the skipped path (research R5 open check); fix if it does, covered by T022(b), in `packages/backend/src/services/import-run-service.ts`

**Note**: backend integration tests for T013/T014/T022/T025/T038 live together in `packages/backend/test/integration/tls-certificate-import.test.ts`; T026/T027 in `tls-certificate-attention.test.ts` (one DB container each). The no-write/compare/classify decision logic is the pure `planCertificateUpdate` in core with its own unit tests (`packages/core/test/monitoring/certificate-plan.test.ts`).

**Checkpoint**: US1 + US2 pass.

---

## Phase 5: User Story 3 — A changed certificate needs attention until acknowledged (P1)

**Goal**: change → updated record, classified history, Needs-attention entry; acknowledge clears; re-change re-raises.

**Independent Test**: record cert A, serve B, run → attention entry + audit; acknowledge → gone; serve C → returns.

### Tests (write first, must fail)

- [X] T025 [P] [US3] Integration tests in `packages/backend/test/integration/tls-certificate-change.test.ts`: new fingerprint merges details, sets `changedAt`, stores `previous {fingerprintSha256, issuer, notAfter, classification}`, writes one `entity_changes` row `certificate.changed` with `{classification, before, after}` for each classification (`RENEWED`, `ISSUER_CHANGED`, `IDENTITY_CHANGED`); `TLS_ABSENT` after a stored cert → `TLS_REMOVED`, `certificate:null`, Component kept ACTIVE; a second change before ack keeps latest `changedAt`
- [X] T026 [P] [US3] Dashboard tests in `packages/backend/test/integration/dashboard.test.ts` (extend): `CERTIFICATE_CHANGED` item appears with label/detail/href/`at`; absent when `acknowledgedAt >= changedAt`; absent for RETIRED Component; respects `ATTENTION_LIMIT`; baseline-only Component produces none
- [X] T027 [P] [US3] Route tests for `POST /api/v1/components/:id/certificate/acknowledge` in `packages/backend/test/integration/certificate-acknowledge.test.ts`: 200 sets `details.acknowledgedAt` + `entity_changes certificate.acknowledged`; idempotent; 404 for non-certificate Component; 403 for a role lacking `component:update`; 401 unauthenticated; unknown body fields rejected
- [X] T028 [P] [US3] Contract test update: `docs/openapi.yaml` route coverage, `x-permission` vs `requireRole`, `verifySession` — extend the existing backend contract test under `packages/backend/test/contract/` and add the failing expectation for the new route

### Implementation

- [X] T029 [US3] Change path in `processAsset`: when fingerprints differ, run `classifyCertificateChange`, merge `details` (set `changedAt = now`, `previous`, keep any `acknowledgedAt`), UPDATE the component, and `writeEntityChange({entityType:"component", action:"certificate.changed", changes:{classification, before, after}})` in the same transaction — `packages/backend/src/services/import-run-service.ts`
- [X] T030 [US3] Create `acknowledgeCertificate(componentId, actor)` in `packages/backend/src/services/certificate-service.ts`: 404 `NOT_FOUND` unless `resourceType === "tls:certificate"`; set `details.acknowledgedAt`; write `certificate.acknowledged` audit in one transaction; idempotent
- [X] T031 [US3] Add route `POST /components/:id/certificate/acknowledge` (preHandler `app.verifySession`, `requireRole("component:update")`, Zod `.strict()` empty body, error shape per ADR-071) in `packages/backend/src/routes/components.ts`
- [X] T032 [US3] Add the `CERTIFICATE_CHANGED` item to `AttentionItem.kind` and the dashboard query (ACTIVE CERTIFICATE Components, `details->>'changedAt'` set and `acknowledgedAt` null or earlier; Kysely parameterized JSON operators only — no `sql.raw`; limit `ATTENTION_LIMIT`; label `"<endpoint> certificate changed"`, detail `"<classification> · <relativeTime>"`, href to the Component) in `packages/backend/src/services/dashboard-service.ts`
- [X] T033 [US3] Update `docs/openapi.yaml`: `AttentionItem.kind` enum += `CERTIFICATE_CHANGED`; new `/components/{id}/certificate/acknowledge` operation with `x-permission: component:update`; regenerate `docs/api.md` via `pnpm --filter @componode/backend docs:api`
- [X] T034 [P] [US3] Frontend: add `CERTIFICATE_CHANGED` to the kind union in `packages/frontend/src/api/types.ts` and a mapper test + warning tone in `packages/frontend/src/api/mappers/dashboard.ts` / `packages/frontend/src/test/unit/ux-mappers.test.ts`; update the attention card copy ("Failures, expiring secrets, changed certificates and overdue sunsets") in `packages/frontend/src/ux/components/dashboard/attention-list.tsx`
- [X] T035 [US3] Frontend: add an **Acknowledge** button (visible only to roles with `component:update`, disabled while pending, toast on success, invalidates dashboard + component queries) and the "changed {time} · {classification} · previous issuer/notAfter" summary to the Certificate panel; hook in `packages/frontend/src/api/hooks/` (new `certificates.ts`); tests in `packages/frontend/src/test/unit/certificate-panel.test.tsx`

**Checkpoint**: full change → attention → acknowledge loop works.

---

## Phase 6: User Story 4 — Configuring tracking per endpoint (P2)

**Goal**: users can see/change tracking per instance; legacy configs work unchanged; guides explain the feature.

**Independent Test**: toggle the checkbox, save, run; behaviour matches US1 scenarios 3 and 4; an untouched legacy config is tracked by default.

- [X] T036 [P] [US4] Frontend test: the web/api profile instance builder renders a "Track TLS certificate" checkbox, default checked for `https://` URLs, hidden/disabled for `http://`, and serializes `trackTlsCertificate` only when the user changes it from default — in `packages/frontend/src/test/unit/` (next to the existing web/api importer form test; locate via `grep -rl "instanceKey" packages/frontend/src`)
- [X] T037 [US4] Implement the checkbox in the nested profile/instance builder component (ADR-126 approved custom control) found in T036
- [X] T038 [P] [US4] Backend integration test: a stored pre-feature scope (no `trackTlsCertificate`, no `importDeclaredEdges`) produces certificate Components and the dependency edge, and `importDeclaredEdges:false` suppresses the edge but keeps the Component — `packages/backend/test/integration/tls-certificate-legacy-scope.test.ts`
- [X] T039 [P] [US4] Update `docs/importers/web-url.md` and `docs/importers/api-url.md`: what is stored, the new per-instance field, the optional `importDeclaredEdges`, untrusted-certificate capture (verification disabled for this handshake only), reading the Needs-attention entry, acknowledging, first-sighting baseline, load-balancer flapping caveat, common failures; then `pnpm --filter @componode/backend docs:importers` to refresh generated regions

**Checkpoint**: all four stories complete.

---

## Phase 7: Polish & cross-cutting

- [X] T040 [P] Playwright journey `playwright/tests/importers/tls-certificate-tracking.spec.ts`: create a Web URL collection against a TLS fixture service (add to the e2e compose/fixtures under `playwright/fixtures/`), run import → Certificate Component + dependency visible, run again → unchanged, rotate cert → Needs-attention entry on dashboard, open Component → Acknowledge → entry gone, rotate again → returns; also opt-out checkbox path
- [X] T041 [P] Docs: `docs/using-the-catalog.md` (Needs-attention list + certificate Components), `docs/url-checks.md` (replace "alerting is a separate, future capability" with a pointer to certificate-change entries while keeping notification delivery future), `docs/roadmap.md` (spec 096 under Shipped; revise Next), `docs/ux.md` if the attention card copy or Component detail changed; add any new doc page to `docs-site/.vitepress/config.ts` sidebar
- [X] T042 Add a minor changeset (`.changeset/tls-certificate-tracking.md`) for `@componode/core`, `@componode/backend`, `@componode/frontend`, `@componode/importer-web-url`, `@componode/importer-api-url`; **do not** change manifest `version` fields — deferred consolidation (memory: project-pending-importer-version-bump); note the pending 2.1.0 bump in the PR body
- [X] T043 Flip `specs/096-tls-certificate-tracking/spec.md` `Status` to `Shipped` in the ship commit; confirm ADR-137 amends list and the three `Amended by ADR-137` back-pointers (ADR-126, ADR-133, ADR-112) are present and `researches/architecture-decisions.md` lists ADR-137
- [X] T044 Documentation impact gate: `pnpm --filter @componode/backend docs:api:check docs:importers:check docs:schema:check docs:sidebar:check docs:oracle:check`
- [X] T045 Full verification for changed packages: `pnpm lint && pnpm typecheck && pnpm test && pnpm build` in `packages/core`, `packages/backend`, `packages/frontend`, `packages/importer-web-url`, `packages/importer-api-url`; `pnpm audit --prod --audit-level=high`; `pnpm e2e --grep "tls certificate"` in `playwright/`; walk quickstart.md

---

## Dependencies & Execution Order

- Phase 1 → Phase 2 (blocking) → stories. US2 builds on US1's `processAsset` baseline (T020 → T023); US3 builds on US2's compare branch (T023 → T029). US4's UI (T037) and docs (T039) are independent of US2/US3 after Phase 2 but T039 documents US3 behaviour, so write it last.
- Within each story: tests → core/helper → importer → backend → frontend/docs.
- Same-file serialisation: all `processAsset` edits (T009, T020, T023, T024, T029) touch `import-run-service.ts` — keep sequential.

## Parallel Opportunities

- Phase 2: T003, T004, T006, T008 together.
- US1 tests T010–T014 together; importers T017/T018 together.
- US3 tests T025–T028 together; T034 alongside T029–T032.
- US4: T036, T038, T039 together.
- Polish: T040, T041 together.

## Implementation Strategy

- **MVP**: Phases 1–3 (US1) deliver inventory + dependency; ship-quality requires US2 + US3 (all P1) before PR, since without comparison/attention the feature's purpose isn't met.
- Deliver in order US1 → US2 → US3 → US4 → Polish; stop at each checkpoint to run its independent test.

## Notes

- Importers stay pull-only and depend only on `@componode/core`; no `sql.raw`; certificate fields are not secrets but nothing from request bodies/PEMs beyond the listed fields is logged.
- No DB migration; if one becomes necessary, run `docs:schema` and ADR-077 amendment.

---

## Phase 8: Convergence

- [X] T046 [P] Write a failing regression test that an Import Agent–bound web-url config (remote run path) with a stored scope lacking `importDeclaredEdges` creates the `CERTIFICATE` Component and the profile→certificate `DEPENDS_ON` edge (provenance `IMPORTER`), and that `importDeclaredEdges: false` suppresses only the edge — extend the remote-run harness in `packages/backend/test/integration/import-run-edges.test.ts` (or a new `tls-certificate-remote-run.test.ts`) per Spec edge case "run executed by an Import Agent" (missing)
- [X] T047 Replace the inline gate `manifest.declaredEdgesConfigKey !== undefined && scope[manifest.declaredEdgesConfigKey] === true` in the remote-run config resolution with `isDeclaredEdgesEnabled(manifest, scope)` in `packages/backend/src/services/remote-run-service.ts` (~line 1186) so Agent-run and Hub-run behave identically per FR-015, plan R4, ADR-137 item 6 (contradicts)
- [X] T048 [P] Assert in `packages/backend/test/integration/tls-certificate-import.test.ts` that after the import the endpoint ComponentInstance status is unchanged by the certificate Component/edge and that the owning Product's derived health is identical with and without the `DEPENDS_ON` edge (certificate Component has no instances) per FR-016 / SC-005 (partial)

---

## Phase 9: Review

- [X] T049 Update the stale ADR-133 gate prose in `docs/architecture.md` to describe `declaredEdgesDefault` and the explicit `false` opt-out; drop the "to be created" note from the ADR-137 `Spec:` line (code-review: standards)
- [X] T050 Render a human-readable classification ("Issuer changed", "TLS removed", …) in the Needs-attention entry detail via a shared core `CERTIFICATE_CHANGE_LABELS` per FR-013, and reuse it in the Component panel (code-review: spec)
- [X] T051 Replace the three copies of the pending predicate (`changedAt > acknowledgedAt`) with one core `isCertificateChangePending`, used by the acknowledge service, the dashboard query and the Component panel (code-review: standards, Duplicated Code)
- [X] T052 Replace hard-coded `"CERTIFICATE"` / `"tls:certificate"` literals with the core `CERTIFICATE_CATEGORY` / `CERTIFICATE_RESOURCE_TYPE` constants in backend and frontend (code-review: standards, Primitive Obsession)
- [X] T053 De-flake the US1 import integration test by polling for the post-run edge pass (code-review: found during verification)

### Review findings accepted without change (judgement calls)

- Same-fingerprint reappearance after `TLS_REMOVED` is labelled `RENEWED` — the classification set is closed by ADR-137; it still re-raises attention.
- Dashboard certificate query filters/sorts in JS — bounded by the number of changed certificates; revisit if the catalog grows.
- Duplicated certificate-asset block across the two importers — they must stay independent (ADR-065); a shared core helper is a possible follow-up.
- `importDeclaredEdges` collection-level switch — ratified in ADR-137 (edge gate default).
- Node built-ins in the core barrel — `pnpm build` of the frontend is clean; `utils/secrets.js` already pulled in a browser-external stub before this change.
