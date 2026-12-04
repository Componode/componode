# Contract: Component observed-topology read API

## Endpoint

`GET /api/v1/components/{id}/observed-topology`

Authenticated session required. Side-effect-free. Strict Zod query validation; unknown query params reject with `VALIDATION_FAILED`.

## Query

| Param | Type | Default | Meaning |
| --- | --- | --- | --- |
| `direction` | `forward` \| `reverse` | `forward` | `forward`: subjects belonging to this component; `reverse`: subjects targeting this component |
| `includeGone` | boolean-ish | `false` | include `GONE` subject instances, clearly carrying their status |
| `page` | integer ≥ 1 | `1` | 1-based page |
| `pageSize` | integer 1–100 | `25` | rows per page |

## Response 200

```ts
{
  component: RelatedComponentRef;
  direction: "forward" | "reverse";
  data: ObservedTopologyClaimItem[];
  pagination: { page: number; pageSize: number; total: number; pageCount: number; hasNext: boolean };
  visibility: {
    hiddenClaimCount: number; // rows preserved but hidden by current binding/source lifecycle
  };
}
```

`ObservedTopologyClaimItem` groups exact visible corroboration and carries relation, subject instance, target component, destination where applicable, and provenance observations. Direct one-hop claims only; no recursion.

## Errors

- `400 VALIDATION_FAILED` — malformed id/query or unknown query field.
- `401 UNAUTHENTICATED` — no valid session.
- `404 NOT_FOUND` — component does not exist.

## Compatibility

`/api/v1/components/{id}/relationships` is unchanged. Topology does not appear in typed Component dependency lanes, Product health, Product hierarchy, impact analysis, or the attention dashboard.
