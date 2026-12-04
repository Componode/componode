# Contract: observed-topology read enrichment

The endpoint shape, authentication, validation, direction semantics, pagination, visibility, and lifecycle filtering remain owned by spec 091/ADR-136. This feature makes one additive response enrichment.

## Additive claim field

Every serialized `ObservedTopologyClaimItem` includes:

```jsonc
{
  "subjectComponent": {
    "id": "uuid",
    "name": "payments-web",
    "slug": "payments-web",
    "category": "CONTAINER",
    "provider": "DOCKER",
    "resourceType": "container",
    "lifecycle": "ACTIVE"
  }
}
```

- `subjectComponent` is required on every claim item in both forward and reverse reads.
- It describes the Component that owns `subjectInstance` and must be consistent with `subjectInstance.componentId`.
- It uses the same field shape as `targetComponent`.
- It is read-only derived catalog identity, not a new persisted claim attribute.
- Clients must not treat its presence as a causal dependency or product relationship.

## Backend population rule

The existing bounded observed-topology read joins the subject instance's owning Component in the same query that already joins the subject instance, target Component, Source, and bound config. The enrichment must not introduce per-row queries or change pagination keys/counts.

## Compatibility and documentation

- No endpoint path, method, query parameter, permission, error code, migration, importer contract, or write semantics change.
- `docs/openapi.yaml` must document the field in the same change; generated `docs/api.md` regions are refreshed through `docs:api`.
- Existing clients may ignore the additive field. Frontend code uses it for reverse-row workload identity/navigation.
