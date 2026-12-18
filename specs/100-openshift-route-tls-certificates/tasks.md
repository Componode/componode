# Tasks: OpenShift Route TLS Certificate Tracking

**Input**: Design documents from `/specs/100-openshift-route-tls-certificates/`

**Prerequisites**: plan.md, spec.md, research.md (R1–R9), data-model.md, contracts/importer-config.md, quickstart.md

**Tests**: Included — constitution VI (test-first) is non-negotiable: each change is preceded by a failing test. Every importer unit test exercises `validateDiscoveredAsset`.

**Organization**: Grouped by user story. US1 = Route certificates appear, US2 = unchanged quiet / changed needs attention, US3 = safe + degrading + rollout.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: parallel (different files, no dependency on incomplete tasks)
- Importer paths are under `packages/importer-openshift/`; core under `packages/core/`; backend under `packages/backend/`.

**Encoding warning**: `packages/importer-openshift/src/importer.ts` contains one legacy non-UTF-8 byte; Edit/Write refuse it. Change it with a byte-safe Python read/replace/write (`surrogateescape`, preserve CRLF/LF). Other files are edited normally.

---

## Phase 1: Setup — verify the seams (research R9)

- [x] T001 Verify genericity: `grep -rn "CERTIFICATE_CHANGE_LABELS\|certificate.changed\|CERTIFICATE_CHANGED" packages/backend/src packages/frontend/src packages/agent/src` and confirm nothing gates certificate display, attention or acknowledge on provider `WEB_URL`/`API_URL`; record the result as a verification line in `research.md` R9.

---

## Phase 2: Foundational — shared core model and report-only path (blocks all stories)

- [x] T002 [P] `packages/core/test/monitoring/declared-certificate.test.ts` — failing tests for `summarizeDeclaredCertificate(pem)`: single leaf (subject, issuer, SANs, serial, dates, key type/bits, signature algorithm, SHA-256 fingerprint); leaf + chain (issuerChain holds subject+fingerprint only, de-duplicated); expired and self-signed still parse; `trusted === null` and `authorizationError === "NOT_ASSESSED"`; malformed text, empty, no PEM block, and input over the size cap throw a typed error whose message contains no input text; text with an appended private-key block never surfaces it.
- [x] T003 `packages/core/src/monitoring/tls-certificate.ts` (+ export in `src/index.ts`) — implement `summarizeDeclaredCertificate(pem)` reusing the existing `summarize()`; cap input at 64 KiB; typed `DeclaredCertificateError` with fixed reason codes `CERT_UNREADABLE` | `CERT_TOO_LARGE`; widen `CertificateSummary.trusted` to `boolean | null` in `src/monitoring/certificate.ts`.
- [x] T004 [P] `packages/core/test/monitoring/certificate-plan.test.ts` + `certificate-classify.test.ts` — failing tests: observation `NOT_DECLARED` with a stored certificate → write, classification `CERTIFICATE_NOT_DECLARED`, `previous` retained, `tlsAbsent` true, `changedAt` set; repeated `NOT_DECLARED` → skip; `NOT_DECLARED` with no stored row → skip with no baseline write; certificate declared again after `NOT_DECLARED` → classified change from the retained summary; `UNAVAILABLE` still leaves a stored record untouched; `readCertificateAssetDetails` round-trips `NOT_DECLARED` and degrades unknown states to `UNAVAILABLE`; constants test: `CERTIFICATE_CHANGE_LABELS.CERTIFICATE_NOT_DECLARED === "Certificate no longer declared"`.
- [x] T005 `packages/core/src/constants/certificate.ts` + `src/monitoring/certificate.ts` — add `CERTIFICATE_NOT_DECLARED` to `CERTIFICATE_CHANGE_CLASSIFICATIONS` and `CERTIFICATE_CHANGE_LABELS`; add the `NOT_DECLARED` observation state, `planCertificateUpdate` handling, and `readCertificateAssetDetails` parsing per data-model.md.
- [x] T006 [P] `packages/core/test/contracts/` — failing tests: `DiscoveredAsset.reportOnly` accepted only as an optional boolean, `validateDiscoveredAsset` rejects a non-boolean, and an unknown extra field is still rejected.
- [x] T007 `packages/core/src/contracts/discovered-asset.ts` — add optional `reportOnly?: boolean` (documented: "report-only certificate assets create no Component when none exists", ADR-137 Amendment) and validator support.
- [x] T008 [P] `packages/backend/test/integration/route-certificate.test.ts` — failing integration tests (OpenShift-shaped assets, Hub path): a `reportOnly` CERTIFICATE asset with observation `NOT_DECLARED` and no stored row creates no Component, no membership and no attention item and is not counted as created; the same asset after an `OBSERVED` baseline records a `certificate.changed` entity change classified `CERTIFICATE_NOT_DECLARED`, keeps the Component, and raises the attention item until acknowledged; unchanged `OBSERVED` runs leave the row byte-identical.
- [x] T009 [P] `packages/backend/test/integration/remote-run.test.ts` — failing remote-agent test with the same report-only asset (skipped without a stored row; classified with one).
- [x] T010 `packages/backend/src/services/import-run-service.ts` + `remote-run-service.ts` — `processAsset` returns `{ skipped: true, … }` before inserting when `asset.reportOnly` is true, the category is `CERTIFICATE`, and no stored row exists; both callers `continue` without recording the asset as yielded/created. Confirm T008/T009 pass and spec 096 integration tests are unchanged.

**Checkpoint**: core summarizer + `NOT_DECLARED` + report-only path green; Web/API certificate tests unchanged and passing.

---

## Phase 3: User Story 1 — Route certificates appear in the catalog (P1)

**Goal**: opt-in tracking creates one Certificate Component per Route that declares a certificate, and the Route depends on it.

**Independent Test**: run the importer unit tests with a Route fixture declaring a certificate; assert one CERTIFICATE asset and (with declared edges on) a dependency from the Route.

- [x] T011 [P] [US1] `test/config.test.ts` — failing tests: `trackRouteCertificates` defaults `false`; `true` accepted; non-boolean rejected; unknown keys still rejected; `importDeclaredEdges: true` is accepted with `trackRouteCertificates: true` alone and still rejected with neither it nor `includePodImageSbom`; manifest version `1.3.0`.
- [x] T012 [US1] `src/config.ts` + `src/manifest.ts` + `src/importer.ts` (byte-safe) — add `trackRouteCertificates: z.boolean().default(false)` with the contracts/importer-config.md description; relax the `importDeclaredEdges` refine; bump manifest and importer version to `1.3.0`; update the agent lockstep test `packages/agent/test/openshift-executor.test.ts` to `1.3.0`.
- [x] T013 [P] [US1] `test/route-certificate.test.ts` — failing tests for `routeCertificateAsset(ctx, project, route)`: Route declaring a PEM → `reportOnly` CERTIFICATE asset (`externalId <route externalId>:tls`, `details.endpoint`, `observation` `OBSERVED`) that passes `validateDiscoveredAsset`; Route with termination `edge`/`reencrypt` and no certificate, and a `passthrough` Route → `NOT_DECLARED`; unreadable text → `UNAVAILABLE` with the fixed reason code; chain handling; two Routes sharing one certificate → distinct assets; the function receives only the certificate string (a key sentinel on the Route never appears in the result).
- [x] T014 [US1] `src/route-certificate.ts` (NEW) — implement `routeCertificateAsset` and `certificateRelationship` using core `summarizeDeclaredCertificate`; read only `route.spec.tls.certificate` and `termination`.
- [x] T015 [P] [US1] `test/importer-route-certificate.test.ts` — failing wiring tests with a mocked API: option off → no certificate assets and `routeAsset` unchanged (same request log as before); option on → one certificate asset per declaring Route, yielded after Routes; Route gets `relationships` with the dependency only when `importDeclaredEdges` is on and the evidence was read, omitted when unreadable; `NOT_DECLARED` Routes emit a report-only asset and no relationship; every asset passes `validateDiscoveredAsset`.
- [x] T016 [US1] `src/importer.ts` (byte-safe) + `src/mapping.ts` — wire `trackRouteCertificates` into the Route loop; emit certificate assets, attach `relationships` per T015, counts-only log line `"openshift route certificates"`.
- [x] T017 [P] [US1] `test/rbac-coverage.test.ts` — failing/confirming test: a run with `trackRouteCertificates` on makes no request beyond the Route list and the documented ClusterRole is unchanged (FR-019).

**Checkpoint**: US1 verifiable by `pnpm --filter @componode/importer-openshift test`.

---

## Phase 4: User Story 2 — quiet when unchanged, attention when changed (P1)

**Goal**: baseline silent, unchanged runs write nothing, replacement and "no longer declared" raise classified attention items.

- [x] T018 [P] [US2] `packages/backend/test/integration/route-certificate.test.ts` — extend (failing first): full lifecycle with Route-shaped assets — baseline (no attention), 10 unchanged runs (record and timestamps identical, zero history/attention rows), renewed, issuer changed, identity changed, no-longer-declared, re-declared, acknowledge via the existing endpoint, later change re-raises; `trusted: null` persists and round-trips through the component read API.
- [x] T019 [P] [US2] `packages/frontend/src/test/unit/certificate-panel.test.tsx` + `certificate-details` tests — failing tests: `trusted: null` renders "Trust not assessed" (no "Untrusted"); the `CERTIFICATE_NOT_DECLARED` change shows its label in the panel and attention item.
- [x] T020 [US2] `packages/frontend/src/ux/components/catalog/certificate-details.tsx` — render `null` trust as a neutral "Trust not assessed" badge and keep the existing badges for booleans; confirm the new classification label flows from core constants.

---

## Phase 5: User Story 3 — safe, degrading, easy to roll out (P2)

- [x] T021 [P] [US3] `test/route-certificate.test.ts` + `test/importer-route-certificate.test.ts` — failing tests: a Route resource whose `spec.tls.key` holds a sentinel produces no sentinel in any asset, marker, log line or thrown error across success, malformed and oversize cases; a malformed certificate on one Route leaves other Routes and prior records untouched and sets per-Route and cluster `routeCertificates` markers (`UNAVAILABLE`, fixed message); 401, TLS failure, abort and Route-403 still fail the run exactly as before (reuse existing assertions).
- [x] T022 [US3] `src/route-certificate.ts` + `src/importer.ts` + `src/mapping.ts` — implement markers (`details.capabilities.routeCertificates`) with fixed content-free messages; ensure unreadable evidence never changes prior records or edges.
- [x] T023 [P] [US3] `docs/importers/openshift.md` — document `trackRouteCertificates` (what is tracked, public certificate only, no key/Secret reads, no connection to the Route host, default-certificate and passthrough Routes show none and why, trust not assessed, change classifications incl. "Certificate no longer declared", acknowledge, edge switch interplay, troubleshooting rows); run `pnpm --filter @componode/backend docs:importers` to regenerate the config table.
- [x] T024 [P] [US3] ADRs — append `ADR-137` Amendment (declared-evidence source, nullable trust, `CERTIFICATE_NOT_DECLARED`, `reportOnly`) and `ADR-138` Amendment (`trackRouteCertificates`, no new RBAC, markers, relaxed edge refine); add `**Amended by**` back-pointers on both and update `researches/architecture-decisions.md`.
- [x] T025 [P] [US3] `.changeset/openshift-route-certificates.md` — minor for `@componode/core` and `@componode/importer-openshift`, patch for `@componode/backend`/`@componode/frontend` if their public behaviour changed; describe the setting, the no-new-permission guarantee and the new classification.
- [x] T026 [P] [US3] `CONTEXT.md` — add or confirm vocabulary for "Route certificate"/"Certificate no longer declared" if terms are introduced; otherwise record "no change required" in `research.md`.

---

## Phase 6: Playwright and polish

- [x] T027 `playwright/mocks/openshift/server.ts` — add scenario `route-certs` (Routes: one declaring a valid certificate, one expired, one malformed, one edge without certificate, one passthrough, one carrying a key sentinel; a `route-certs-renewed` and `route-certs-removed` variant switched through the control API) and update the header comment.
- [x] T028 `playwright/tests/importers/openshift-route-certificates.spec.ts` — option off → none; on → Certificate Components with details and "Trust not assessed"; no Component for default/passthrough Routes; unchanged rerun quiet; renewed → classified attention item; acknowledge clears it; no-longer-declared classification; malformed Route does not fail the run and leaves its prior record; sentinel key text appears nowhere in UI or API; disable hides the rows. `afterAll` restores `baseline` and resets the request log.
- [x] T029 [P] `docs/roadmap.md` — add `100-openshift-route-tls-certificates` under Shipped and remove "Route TLS certificate tracking" from the OpenShift follow-ups Next entry.
- [x] T030 `specs/100-openshift-route-tls-certificates/spec.md` — flip `Status` to `Shipped` in the ship commit.
- [x] T031 Documentation impact gate — run `docs:importers`, then `docs:api:check`, `docs:importers:check`, `docs:schema:check`, `docs:sidebar:check`, `docs:oracle:check`; confirm `docs/openapi.yaml` needs no change (no endpoint change) or update it if the classification enum is documented there.
- [x] T032 Regression sweep — `pnpm --filter @componode/core test`, web-url/api-url importer tests, `pnpm --filter @componode/backend` unit + the certificate and import integration files, `pnpm --filter @componode/frontend test`, `pnpm --filter @componode/agent test`.
- [x] T033 Verification — `pnpm lint && pnpm typecheck && pnpm test && pnpm build`, then `cd playwright && pnpm e2e --grep "openshift|certificate"`.
- [x] T034 Run the quickstart (`specs/100-openshift-route-tls-certificates/quickstart.md`) end to end.

---

## Dependencies

Phase 2 blocks everything. US1 (Phase 3) depends on T003, T005, T007, T010. US2 (Phase 4) depends on Phase 2 and T016. US3 (Phase 5) depends on T014/T016. Phase 6 depends on all. Within a phase, every test task precedes its implementation task.

---

## Phase 9: Review

- [x] T035 Keep declaring the Route's `DEPENDS_ON` edge for an unreadable certificate (the backend edge pass is run-wide, so omitting `relationships` retires the edge) in `packages/importer-openshift/src/route-certificate.ts` + `importer.ts`, with importer, unit and backend integration tests; update research R7 and ADR-138 Amendment 5 item 6 (code-review: spec)
- [x] T036 Replace the PEM block regex with a linear `indexOf` scan in `packages/core/src/monitoring/tls-certificate.ts`, with a hostile-input timing test (code-review: standards)
- [x] T037 Add the missing `Amended by ADR-138` back-pointer to ADR-133 and fix the ADR-138 index row amendment order in `researches/architecture-decisions.md` (code-review: standards)
- [x] T038 Mention Route certificates in `docs/using-the-catalog.md` (FR-020) (code-review: spec)
- [x] T039 Rename `certificateExternalIdValue`/`routeAssetValue`, and correct the remote-run skip comment (code-review: standards)
