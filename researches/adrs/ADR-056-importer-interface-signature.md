### ADR-056 — Importer interface signature (supersedes ADR-025)

> **Status:** Ratified

**Context**: [ADR-025](./ADR-025-importer-interface-pull-only-asyncgenerator.md) says `run(config, secretResolver)`. [ADR-055](./ADR-055-importer-secret-resolution.md) pre-resolves
secrets. The signature needs reconciliation + observability/cancellation
hooks.

**Decision**: **`run(config, secrets, context): AsyncGenerator<DiscoveredAsset>`
where `context = {runId, logger, signal, reportPhase, tracer?}`.** `config` is
the typed scope from `importer_configs.scope` (validated against the
importer's declared schema). `secrets` is the resolved `Record<string,
string>`. `context.logger` is the abstracted `Logger` from `core` ([ADR-067](./ADR-067-logger-abstraction.md)).
`context.signal` is an `AbortSignal` for cancellation ([ADR-058](./ADR-058-importer-cancellation.md)).
`context.reportPhase(name)` updates `import_runs.currentPhase` for progress
([ADR-060](./ADR-060-importer-run-coordination.md)). `context.tracer?` is an optional abstracted `Tracer` for opt-in
child spans ([ADR-068](./ADR-068-opentelemetry-tracing-integration.md)). **This supersedes [ADR-025](./ADR-025-importer-interface-pull-only-asyncgenerator.md)'s `run(config, secretResolver)`
signature.**

**Rationale**: Pre-resolved `secrets` replaces `secretResolver` ([ADR-055](./ADR-055-importer-secret-resolution.md)).
`config` is just the `scope` (the importer doesn't need operational fields).
`context` is the necessary addition: [ADR-032](./ADR-032-observability-full.md) mandates Pino + OTel from day
one; the importer needs a logger to participate; `AbortSignal` is essential
for "admin cancels a runaway run"; `runId` enables log correlation;
`reportPhase` enables progress reporting without contract pollution.

## Amendment 1 — Source identity reporting and target resolution (2026-10-31, via ADR-119)

**Context**: [ADR-119](./ADR-119-importer-source-identity-and-lifecycle.md)
makes the `ImporterSource` the durable provenance boundary, and remote
importers need a vetted way to reference Agent-local access routes. Both
extend the enumerated `context` surface this ADR presents as closed.

**Refinement**: `context` gains two members.
`context.reportSourceIdentity(identity)` — the importer reports its
provider-native canonical source identity **before** the first asset
yield, on every run, including empty inventories; the core registers or
matches the `ImporterSource` and stamps `import_runs.sourceId` from it.
`context.resolveTarget(targetId)` — resolves the typed, non-secret target
profile validated by the executor (hub or Agent); calling it is valid
only when the importer's manifest declares `targetRefKey`.
`ImporterManifest` gains optional **`targetRefKey`**: the name of the
config-scope key that carries the `targetId` referencing an entry in the
Agent-local target registry (ADR-116 Amendment 5). The generator contract
(`AsyncGenerator<DiscoveredAsset>`, pull-only, never touches the DB) is
unchanged — both additions report to or read from the executor, never the
database.

---

**Amended by ADR-119**: `context` gains `reportSourceIdentity` +
`resolveTarget`, and `ImporterManifest` gains `targetRefKey` — see
Amendment 1.

**Amended by ADR-120**: `DiscoveredAsset`/`DiscoveredAssetInstance` gain
optional `sourceDetails` — per-source facts persisted on the Source
membership rather than the shared canonical `details` (spec 045).

## Amendment 2 — manifest adoption flags and in-process resolveTarget (2026-10-31, spec 044)

**Refinement**: `ImporterManifest` gains `targetRefKey?: string` (names the
config-scope key carrying the `targetId`) and
`reportsSourceIdentity?: boolean` (declares the importer reports source
identity before first yield). The flag distinguishes adopting importers
(contract violation when a run yields without reporting —
`errorType = CONTRACT_VIOLATION`) from not-yet-migrated ones (legacy
unattributed path until their named wave). `ImporterContext`'s new
members are required; the in-process `resolveTarget` is a stub that
always throws — target profiles resolve only on Import Agents
(ADR-116 Amendment 5/6).

---

**Amended by ADR-121**: `Importer.testSecrets` gains an optional third
parameter `resolvedTarget?: unknown` carrying the preflight-resolved
`TargetProfile` on agents (ADR-121 item 3); `ImporterManifest` gains
`requiresAgent?: boolean` — configs for such importers must bind an
Import Agent.

---

**Amended by ADR-122**: `resolveTarget` is no longer Agent-only — the Hub supplies the same preflight-resolved profile; `ImporterManifest` gains optional `targetProfileSchema` (spec 049).

---

**Amended by ADR-122 Amendment 2 / ADR-138 Amendment 9**: `ImporterManifest` gains optional `targetKind` (`DOCKER`|`OPENSHIFT`, default `DOCKER`) and `targetRefOptional` (default `false`); an optional `targetRefKey` may be absent on the Hub and is never required on an Agent (spec 104).

## Amendment 3 — Importer category, maturity, and capability tags (2027-01-02, ADR-142)

`ImporterManifest` declares one `category`, a `maturity` (`LIVE` or `SCAFFOLD`)
and capability tags, read by the importer picker and the generated importer
docs. The server rejects a new config for a `SCAFFOLD` importer unless an ADMIN
setting allows it; existing configs keep working. The metadata does not change
execution or the `Importer` interface. See [ADR-142](./ADR-142-dashboard-evidence-and-navigation.md).

---

**Amended by ADR-142**: see Amendment 3.

---

**Amended by ADR-145**: `sourceDetails.topics` is the documented convention for
imported tags. See [ADR-145](./ADR-145-imported-tags-for-product-suggestions.md).
