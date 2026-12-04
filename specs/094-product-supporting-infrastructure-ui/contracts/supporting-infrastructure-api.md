# Contract: Product supporting-infrastructure summary API

## Endpoint

`GET /api/v1/products/{slug}/supporting-infrastructure/summary`

OpenAPI path documentation follows the repository's existing convention of documenting paths without the `/api/v1` prefix: `/products/{slug}/supporting-infrastructure/summary`.

## Authentication and safety

- Authenticated catalog read; uses the same `verifySession` boundary as Product detail.
- No additional write-oriented role is required.
- Side-effect-free on domain state.
- Unknown Product slug returns `404` with the standard `{code, message}` shape and `NOT_FOUND` code.
- Query validation is strict Zod; unknown query fields return `400 VALIDATION_FAILED` with standard invalid-parameter detail.

## Query

| Parameter | Type | Default | Meaning |
| --- | --- | --- | --- |
| `includeGone` | boolean query param (`true`/`false`) | `false` | Include `GONE` subject instances in visible/hidden aggregate semantics |

No pagination parameters exist. The response is aggregate metadata keyed to the Product detail's already materialized reachable Component collection; it is not a standalone browsable list.

## Response 200

```jsonc
{
  "product": {
    "id": "uuid",
    "name": "Payments",
    "slug": "payments"
  },
  "includeGone": false,
  "scope": {
    "reachableComponentCount": 4,
    "componentsWithVisibleSupport": 2,
    "componentsWithoutVisibleSupport": 2,
    "hiddenClaimCount": 3
  },
  "components": [
    {
      "component": {
        "id": "uuid",
        "name": "payments-web",
        "slug": "payments-web",
        "category": "CONTAINER",
        "provider": "DOCKER",
        "resourceType": "container",
        "lifecycle": "ACTIVE"
      },
      "depSources": [
        { "kind": "DIRECT" }
      ],
      "visibleTargetCount": 3,
      "hiddenClaimCount": 1
    }
  ]
}
```

## Count semantics

- The reachable set is exactly the existing `productComponentScope` behavior: direct Components, current members of depended ComponentGroups, and Components inherited through composed child Products, deduplicated across paths.
- `visibleTargetCount` counts distinct visible non-retired target Components across all three topology relations and all subject instances of the reachable Component. It does not count raw claim rows, destinations, subject instances, or provenance entries.
- `hiddenClaimCount` counts persisted topology claim rows hidden by current Source/config visibility after the same target-retirement and gone-subject filtering semantics used by the observed-topology detail read.
- Scope totals are derived from the per-Component entries. `componentsWithoutVisibleSupport` includes Components with hidden-but-no-visible evidence; hidden evidence remains count-only.
- `depSources` preserve the existing `DIRECT`/`GROUP`/`INHERITED` attribution and are not a new reachability model.

## Non-goals

- No topology detail rows are returned by this endpoint. Expanded rows use the canonical component observed-topology read.
- No `CONSUMES_FROM` expansion, recursive topology, reverse impact analysis, health status, security posture, write action, suppression, or inference is added.
- No database migration, importer behavior change, persistence change, or reconciliation change is required.

## Documentation

Because this is a new endpoint, `docs/openapi.yaml` must be updated in the same change and generated API documentation must be refreshed through the owning `docs:api` workflow. Backend route contract tests must cover route registration, authentication, strict query validation, `404` behavior, and OpenAPI/security metadata consistency.
