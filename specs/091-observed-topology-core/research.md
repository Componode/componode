# Research: Observed Topology Core

## Decision 1: Typed claim tables

**Decision**: Create `observed_runs_on_claims`, `observed_attached_to_claims`, and `observed_mounts_claims` rather than reusing component-edge junctions or creating one polymorphic table.

**Rationale**: ADR-048 requires typed relational persistence. Subject, target, Source, qualifier, and index shapes differ by relation; `MOUNTS.destination` is part of claim identity. Typed tables preserve integrity and make reverse fan-out indexes straightforward.

**Alternatives considered**: existing ADR-133 junctions (wrong subject granularity and provenance/suppression semantics); one polymorphic table (erases relation-specific identity and violates the typed doctrine).

## Decision 2: Completed-run-only write pass

**Decision**: Collect topology declarations in memory during asset streaming and apply them in one transaction after source-scoped reconciliation and before terminal `COMPLETED` status. The same service runs in hub and remote-agent completion paths.

**Rationale**: Per-asset transactions commit long before terminal status is known. Writing claims there would violate the requirement that failed/cancelled/interrupted/partial runs write and retire nothing. A shared service preserves lockstep behavior across execution modes.

**Alternatives considered**: write during `processAsset` (fails terminal-status semantics); implement separate hub/remote passes (drift risk).

## Decision 3: Subject-scoped authority and disappearance reconciliation

**Decision**: A present `observedTopology` field replaces exactly that subject instance's prior claims for the reporting Source. Absent fields preserve claims. After reconciliation, delete all claims for the Source whose subject no longer has a current active Source→instance membership for the run.

**Rationale**: This implements presence-sensitive authority without requiring the core to know provider-specific carrier types. Disappeared subjects are detected through the existing membership reconciliation unit, so an authoritative empty workload inventory still retires claims even when no carrier exists to emit `[]`.

**Alternatives considered**: run-level authority flag (unnecessary new protocol); provider/carrier registry in core (leaks provider semantics into the generic core).

## Decision 4: Same-run/same-Source resolution and incomplete sets

**Decision**: Resolve `targetExternalId` against the externalId→component map collected from the current run only. If any genuine target in a subject's set is unresolved, skip the entire replacement for that subject and preserve prior claims. Drop duplicates and self-references; malformed payloads remain contract-validation failures that reject the asset without failing the run.

**Rationale**: Prevents silently partial provider truth and cross-run/cross-Source federation by accident. Existing validation-error behavior already rejects malformed assets without aborting the run.

**Alternatives considered**: drop only unresolved entries (silent partial truth); fall back to existing catalog rows (cross-run federation, explicitly deferred).

## Decision 5: Fixed opt-in key and visibility predicate

**Decision**: Use the standardized scope key `importObservedTopology`. Completed-run insert/refresh/replacement writes apply only when the running config has `scope.importObservedTopology === true`; disappearance deletion always applies. Reads show rows only when the reporting Source is not `RETIRED` and its currently bound config scope has boolean `true` for that key.

**Rationale**: Matches the ratified Docker key while keeping the core provider-neutral. Visibility follows the current binding rather than the historical run's config, making rollout reversible while preserving rows.

**Alternatives considered**: manifest-declared key (extra indirection with no current consumer); visibility based on the writing run's config (stale visibility after config edits); hard delete on disable (loses reversible rollout semantics).

## Decision 6: Dedicated paginated read

**Decision**: Add `GET /api/v1/components/{id}/observed-topology` with strict query params `direction=forward|reverse` (default `forward`), `includeGone` (default false), `page` (default 1), and `pageSize` (default 25, max 100). Return a paginated claim list plus component, direction, visibility summary, and pagination metadata. Do not alter `/components/{id}/relationships`.

**Rationale**: Preserves ADR-128's typed relationship payload while giving later Component/Product UIs a stable seam. Page bounding satisfies the reverse fan-out constraint and ADR-130 list conventions.

**Alternatives considered**: expand relationships payload (erases boundary and breaks existing consumers); unpaginated combined forward+reverse response (unbounded fan-out).

## Decision 7: Exact corroboration representation

**Decision**: Persist one row per reporting Source. API reads group only exact visible corroboration — same subject instance, relation, target, and destination — into one claim item with a `provenance` array containing every visible independent Source/run observation. Distinct instances are never merged.

**Rationale**: Preserves first-writer-independent persistence while keeping reads understandable. Hidden Source rows never contribute provenance to visible output.

**Alternatives considered**: expose duplicate rows for corroborating Sources (noisy); deduplicate across distinct instances (false logical union).

## Decision 8: Documentation and architecture record

**Decision**: Re-record ADR-136 as the architecture decision covering the whole observed-topology model, implement only the core slice in this spec, and add targeted back-pointers in ADR-048, ADR-057, ADR-103, ADR-121, ADR-128, the ADR index, and `CONTEXT.md`. Update `docs/openapi.yaml` and regenerate `docs/api.md`/`docs/schema` outputs as required.

**Rationale**: The user directed the monolithic draft to be discarded, but the ratified architecture is still the plan baseline. Recording it here gives later carrier/UI specs a stable reference without implementing their scope.

**Alternatives considered**: embedding the decision only in the spec (not durable architecture documentation); carrying the monolithic spec forward (violates the user's slicing instruction).
