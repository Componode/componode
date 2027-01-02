### ADR-112 — Derived product health from component instance status

> **Status:** Ratified

**Context**: The attention dashboard surfaces unhealthy _instances_, but the
question users ask is "is my _product_ affected?" Instance statuses
(`RUNNING`/`STOPPED`/`ERROR`/`GONE`, ADR-034) already exist — the missing
piece is a derived, documented rollup onto products.

**Decision**:

1. **`health` is a derived read-only field** computed backend-side and
   returned inside the product detail response and as `status` on product
   list rows — never stored, never writable. Shape:
   `{status, perEnv: {<env>: status}, sourceCount}`.

2. **Sources**: the product's **direct** `DEPENDS_ON_COMPONENT` targets —
   including components reached through group edges
   ([ADR-110](./ADR-110-product-dependency-on-component-group.md)) — and
   **not** transitively through `CONSUMES_FROM`. A platform's health is read
   on the platform product itself; transitive rollup would double-report the
   same fault on every consumer.

3. **Aggregation**: worst-of over the source components' non-`GONE`
   instances, ranked `ERROR > STOPPED > RUNNING`. Headline status = worst-of
   `PRODUCTION` instances when any exist, else worst-of all non-`GONE`
   instances; `perEnv` carries the breakdown for the detail page. Instances
   on `RETIRED` components are excluded — a retired logical thing doesn't
   flag the product.

4. **Empty semantics**: a product with no component dependencies, or whose
   sources have no non-`GONE` instances, returns `health: null` and renders
   a muted "—" — absence of data is not health.

5. **Surfacing**: badge on product detail (with per-env breakdown) and
   product list rows; products with `ERROR` health appear in the dashboard
   attention section (which already lists `ERROR`/`GONE` instances).
   GONE-only products do not appear — gone ≠ failing.

**Consequences**: a pure aggregation function (unit-testable) plus service
wiring on the existing product read paths; new frontend badges; no schema
change (statuses and edges already exist). Depends on ADR-110's expansion
for group sources — the rollup spec lands after the edge spec.

**Alternatives considered**: transitive rollup through `CONSUMES_FROM` —
rejected (double-reporting, blurred ownership). Stored `health` column
refreshed by a job — rejected (staleness and a write path for data that is
purely derivable). Simple all-env worst-of headline only — rejected for
PRD-headline + fallback (a DEV `ERROR` shouldn't flag a healthy prod
product, but with no prod instances the all-env signal is the only one).

## Amendment 1 — Monitored instance status is a Product health input (2026-11-03, ADR-126)

**Context**: ADR-126 makes URL Check outcomes authoritative for the current
`ComponentInstance.status` of monitored instances after the first observation.
Product health already derives from those current instance statuses.

**Refinement**: The aggregation formula, source scope, ranking, and empty
semantics in this ADR are unchanged. A URL Check-driven `RUNNING` or `ERROR`
instance status participates in the same direct-dependency rollup as any
other current ComponentInstance status; URL Check observations are not
independently added to Product health.

---

**Amended by ADR-126**: URL Check outcomes can update the ComponentInstance
status consumed by this unchanged derived Product health rollup.

---

**Amended by ADR-137**: certificate Components are health-neutral and the dashboard attention contract gains `CERTIFICATE_CHANGED`.

## Amendment 2 — Effective environment and explanation read (2027-01-02, ADR-144)

The rollup groups instances by `environmentOverride ?? environment`. An
on-demand explanation read returns the counted, other-environment and excluded
instances from the same calculation. Sources, ranking, production preference
and empty semantics are unchanged, and health is still never propagated between
products.

---

**Amended by ADR-144**: see Amendment 2 and [ADR-144](./ADR-144-health-explanation-and-fleet-monitoring.md).
