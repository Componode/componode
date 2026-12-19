---
"@componode/core": minor
"@componode/importer-openshift": minor
"@componode/backend": minor
"@componode/frontend": minor
---

Hub target registry generalisation (spec `107-hub-target-consolidation`,
ADR-139):

- A core target-kind registry now drives the stored-kind check, the API, the
  admin UI and the importer form, so adding a kind (Proxmox, VMware, …) is a
  registry entry, an importer manifest and a migration. See "Adding a target
  kind" in `docs/importer-development.md`.
- New canonical `/api/v1/hub-targets` management API for every kind (create with
  `kind`, read, edit, enable, disable, test, delete, `POST /hub-targets/probe`
  for kinds that support it) plus `GET /hub-targets/kinds`. `/docker-targets*`
  and `/openshift-targets*` are unchanged, permanent aliases.
- Migration 042 renames `docker_targets` to `hub_targets` (constraints and
  indexes included; reversible). Existing audit entity types are unchanged.
- The admin UI has one Targets list, create flow (kind chooser, form generated
  from the importer's profile schema) and detail page. The old Docker targets
  and OpenShift targets page addresses redirect to it.
- The OpenShift manifest declares `targetAlternativeKey: "endpoint"`; the
  importer form no longer special-cases importers. No new permission, no
  wire-protocol change.
