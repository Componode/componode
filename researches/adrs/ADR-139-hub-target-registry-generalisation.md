# ADR-139 — Hub target registry generalisation: kind registry, canonical `/hub-targets`, `hub_targets`

> **Status:** Ratified (2026-12-19)
> **Spec:** `specs/107-hub-target-consolidation`
> **Research:** `researches/hub-target-consolidation_research.md` (grilled 2026-12-19)
> **Amends:** ADR-122 (Amendment 2), ADR-104, ADR-077, ADR-138 (Amendment 9)

## Context

Spec 063/068 introduced Hub-managed Docker targets; spec 104 added OpenShift by
mirroring Docker: only `hub-target-service.ts` is kind-parameterised, while
routes, core schemas, frontend hooks, pages and forms, the save-time config
assertions and the importer form's per-kind branches are near-copies
(~1,400 lines). The table is still named `docker_targets`. Proxmox, VMware and
other kinds are planned, so each new kind would repeat the copy.

## Decision

1. **Canonical management API.** `/api/v1/hub-targets` serves every kind:
   `POST` (body carries `kind` and a profile validated by that kind's
   manifest schema), `GET`/`PATCH`/`DELETE` by id, `POST /:id/enable|disable|test`,
   and `POST /probe` for kinds with the `probe` capability. The existing
   read-only combined list is kept. Permissions are unchanged
   (`importer:target:*`, ADMIN). `/docker-targets*` and `/openshift-targets*`
   remain **permanent, behavior-identical aliases** that call the same service
   with a fixed kind (including `POST /docker-targets/probe`); new kinds get
   `/hub-targets` only. `targetId` stays unique across all kinds.
2. **Kind registry in core.** One registry in `packages/core` describes each
   kind: key, label, owning importer name, audit entity type
   (`<kind lowercased>_target`), whether a test needs a selecting Hub config,
   and capabilities (`probe`). `HUB_TARGET_KINDS` and the DB `kind` CHECK are
   derived from it. A new kind is a registry entry, an importer manifest
   declaring `targetKind`/`targetProfileSchema`, and one migration widening the
   CHECK; no service, route, page or form edit.
3. **Generated forms.** The create/edit form for a kind is generated from the
   manifest's `targetProfileSchema`, with an optional per-kind override
   component (used by Docker for its transport variants).
4. **Table rename.** Migration 042 renames `docker_targets` to `hub_targets`
   (`ALTER TABLE … RENAME`, reversible) and renames its constraints and indexes
   (`docker_targets_*` to `hub_targets_*`). Migrations 024 and 041 are unchanged.
5. **Audit types.** Existing `docker_target`/`openshift_target` entity types
   and their `entity_changes` rows are not rewritten; new kinds follow
   `<kind>_target`. Name lookup reads `hub_targets`.
6. **Generic save-time check.** One check replaces `assertHubDockerConfig` and
   `assertHubOpenshiftConfig`: the selected target exists, is enabled and is of
   the manifest's kind, and the linked `STORED` credentials cover the
   manifest's required `secrets` keys plus the profile's `*Key` references.
7. **Manifest-declared alternative.** `ImporterManifest` gains optional
   `targetAlternativeKey` (OpenShift: `endpoint`), the typed field exclusive
   with `targetRefKey` when `targetRefOptional`. The importer form and the
   service contain no importer names.
8. **Admin UI.** The generic `/targets` pages (list, new with a kind chooser,
   detail) are the only implementation; `/docker-targets*` and
   `/openshift-targets*` UI paths redirect to them.
9. **Facades removed.** `docker-target-service.ts` and
   `openshift-target-service.ts` are deleted.
10. **Extensibility proof.** A test-only fixture kind exercises the full
    lifecycle through `/hub-targets` and the generated form.

## Consequences

- Adding Proxmox/VMware needs no per-kind code outside the importer and one
  registry entry plus migration; an "Adding a target kind" guide is added to
  `docs/importer-development.md`.
- OpenAPI gains one `/hub-targets` operation set; alias operations are
  unchanged. The backend route-contract test (ADR-104) covers both.
- One deploy carries the migration and code together (no dual-name window);
  the rename is metadata-only.
- Tests that mocked the removed facade modules are updated.

## Amendments to earlier ADRs

- **ADR-122 Amendment 2** — the set of kinds is no longer a closed
  two-value enum in code: it is the core registry; the CHECK is derived from it.
- **ADR-104** — route-contract rules extend to the canonical `/hub-targets`
  operations; the two per-kind URL sets are documented permanent aliases.
- **ADR-077** — schema inventory: `docker_targets` becomes `hub_targets`.
- **ADR-138 Amendment 9** — the importer form's typed-alternative key is
  manifest-declared (`targetAlternativeKey`) instead of hardcoded.

## Rationale

The API surface and the table name are the two places a kind-specific name
leaks into every layer; fixing them once is cheaper than a third copy.
Aliases cost a few lines and protect any caller of the existing URLs.

## Alternatives considered

- **Keep per-kind URLs only, generated per kind** — rejected: every new kind
  adds OpenAPI operations and contract-test surface by hand.
- **Fold into `/hub-targets` and deprecate the aliases** — rejected: a
  breaking change for unknown API consumers with no offsetting benefit.
- **Defer the table rename** — rejected: the name misleads for every new kind,
  and the rename gets costlier with each.
- **Rewrite audit entity types to `hub_target`** — rejected: audit history is
  not rewritten.
- **Hand-written form per kind** — rejected as the default (kept as an
  override) because simple kinds should need no frontend code.
