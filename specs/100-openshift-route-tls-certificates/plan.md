# Implementation Plan: OpenShift Route TLS Certificate Tracking

**Branch**: `100-openshift-route-tls-certificates` | **Date**: 2026-12-18 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/100-openshift-route-tls-certificates/spec.md`

## Summary

Add an opt-in `trackRouteCertificates` setting to `importer-openshift`. With it on, the importer parses the public certificate a Route declares in `spec.tls.certificate` (data it already receives when listing Routes), reports one `CERTIFICATE` asset per Route, and declares a `DEPENDS_ON` edge from the Route to it. The certificate record, change detection, history, Needs-attention item and acknowledge flow are the existing ADR-137 machinery; this feature adds an offline PEM reader and a "no longer declared" outcome in the shared core, and a small, generic "report-only" path in the backend upsert so Routes that never declared a certificate create no Component.

## Technical Context

**Language/Version**: TypeScript (Node 22), pnpm workspaces
**Primary Dependencies**: existing only — Node `crypto.X509Certificate` (already used by `core/monitoring/tls-certificate.ts`), Zod, Fastify/Kysely. No new dependency.
**Storage**: PostgreSQL; no migration. Certificate state lives in `components.details` (ADR-137); history in the audit log.
**Testing**: vitest (core, importer-openshift, backend unit + integration), Playwright (mock OpenShift server gains a `route-certs` scenario)
**Target Platform**: Hub and Import Agent (identical behaviour; no network I/O added)
**Project Type**: monorepo packages (`core`, `importer-openshift`, `backend`, `frontend`) + docs/ADRs
**Performance Goals**: parsing is in-memory, one X.509 parse per Route with a certificate; negligible next to the existing Route list
**Constraints**: never read `spec.tls.key` / Secrets / ConfigMaps; no live handshake; no new RBAC; unchanged certificates produce zero writes
**Scale/Scope**: hundreds of Routes per cluster

## Constitution Check

| Principle | Result |
|---|---|
| I Single-organization | pass — no tenant concepts |
| II Importer-first | pass — importer reports, core decides; importer never touches the DB |
| III Two-level taxonomy | pass — reuses category `CERTIFICATE` |
| IV Environment-as-Instance | pass — certificate Component is logical; Route instance unchanged |
| V Factual vs. meaning | pass — only what the Route declares; no guessing for default/passthrough Routes (documented limit) |
| VI Test-first | pass — tasks put failing tests before each change |
| VII Observability | pass — counts-only log line and capability markers; no certificate text or key material logged |

Re-check after design: unchanged (no new surface beyond one additive classification and one additive asset flag).

## Project Structure

### Documentation (this feature)

```text
specs/100-openshift-route-tls-certificates/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/importer-config.md
├── checklists/requirements.md
└── tasks.md
```

### Source Code (repository root)

```text
packages/core/
├── src/constants/certificate.ts        # + CERTIFICATE_NOT_DECLARED classification + label
├── src/monitoring/certificate.ts       # trust nullable; NOT_DECLARED observation; classify/plan
├── src/monitoring/tls-certificate.ts   # + summarizeDeclaredCertificate(pem) (offline, trusted=null)
├── src/contracts/…                      # DiscoveredAsset: optional `reportOnly` for CERTIFICATE (see research R4)
└── test/monitoring/                    # classify + plan + summarize tests

packages/importer-openshift/
├── src/config.ts            # + trackRouteCertificates (default false); importDeclaredEdges refine relaxed
├── src/route-certificate.ts # NEW: read declared cert, build CERTIFICATE asset + edge, markers
├── src/mapping.ts           # routeAsset gains optional relationships to its certificate
├── src/importer.ts          # wiring + counts-only log + markers
├── src/manifest.ts          # version 1.3.0
└── test/                    # route-certificate, config, rbac (no new permission), importer wiring

packages/backend/
├── src/services/import-run-service.ts   # processAsset: report-only asset without stored row => no insert
├── src/services/remote-run-service.ts   # same result handling for agent runs
└── test/integration/                    # OpenShift certificate lifecycle (baseline, unchanged, renewed, not-declared, ack)

packages/frontend/src/ux/components/catalog/certificate-details.tsx  # "Trust not assessed"; label for new classification
playwright/mocks/openshift/server.ts, playwright/tests/importers/openshift-route-certificates.spec.ts
docs/importers/openshift.md, docs/roadmap.md, CONTEXT.md (if vocabulary), researches/adrs/ADR-137*, ADR-138*, architecture-decisions.md
.changeset/openshift-route-certificates.md
```

**Structure Decision**: extend the existing ADR-137 core model rather than fork it; the only cross-package changes are additive and backward compatible.

## Design notes

- **Evidence**: `spec.tls.certificate` only. `key`, `caCertificate`, `destinationCACertificate` are never read into any object that leaves the parser.
- **One asset per Route** with externalId `<routeExternalId>:tls`, identity = the Route, so renewals update in place. The Route declares `DEPENDS_ON` it only while a certificate is declared.
- **Not declared**: a Route with termination `edge`/`reencrypt` lacking a certificate, or `passthrough`, is reported with observation `NOT_DECLARED` flagged report-only. If a Certificate Component already exists the core classifies "Certificate no longer declared"; if none exists nothing is created.
- **Unreadable**: unparseable certificate text reports `UNAVAILABLE` (existing semantics: record untouched, no attention item) plus capability markers; the run never fails.
- **Trust**: not assessable offline, so `trusted: null` with `authorizationError: "NOT_ASSESSED"`; UI shows "Trust not assessed".

## ADR fidelity (AGENTS.md)

- ADR-137 Amendment: offline/provider-declared evidence source, `trusted` nullable, new classification `CERTIFICATE_NOT_DECLARED`, report-only assets.
- ADR-138 Amendment: `trackRouteCertificates`, no new RBAC, markers, `CERTIFICATE` assets from Routes.
- Back-pointers on both ADRs and `researches/architecture-decisions.md` index rows.

## Post-design Constitution re-check

Pass. No principle conflicts; all new behaviour is additive and default-off.
