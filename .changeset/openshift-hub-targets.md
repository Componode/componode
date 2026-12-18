---
"@componode/core": minor
"@componode/importer-openshift": minor
"@componode/backend": minor
"@componode/frontend": minor
"@componode/agent": patch
---

Hub-managed OpenShift targets (spec `104-openshift-hub-targets`, ADR-122
Amendment 2, ADR-138 Amendment 9):

- Administrators register OpenShift cluster API addresses under
  **Administration → OpenShift targets** (`/api/v1/openshift-targets`: list,
  create, view, edit label/description, enable, disable, test, delete). The
  Hub-managed registry gains a `kind` discriminator (`docker_targets.kind`,
  migration 041); Docker targets and their API are unchanged apart from an
  additive `kind` field.
- An OpenShift importer configuration can select a target (`scope.targetId`)
  instead of carrying an `endpoint`; exactly one of the two is required.
  Existing configurations keep working with no migration, and Source identity
  is unchanged when a configuration moves between a typed address and a target.
- The importer form gains a Hub-managed target picker; Agent-run OpenShift
  configurations keep their own endpoint and never use the Hub registry.
- Manifest fields `targetKind` and `targetRefOptional` (core); importer-openshift
  1.7.0.
