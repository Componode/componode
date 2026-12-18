# Research: OpenShift Agent-Local Target Registry

## D1 — Registry file location and shape
- **Decision**: `${SECRETS_DIR}/openshift-targets.json`, envelope `{ "version": 1, "targets": { "<id>": { "endpoint": "https://…" } } }`.
- **Rationale**: `targetRegistryPath` already yields `<importerName>-targets.json`; profile content equals the Hub OpenShift target profile (`openshiftTargetProfileSchema`, strict `{ endpoint }`), so one schema validates both paths and the importer re-validates before network use (ADR-138 A9 item 3).
- **Alternatives**: reuse Docker's `transport` field (rejected — meaningless for OpenShift, and the strict profile schema would reject it).

## D2 — Shared envelope `transport` becomes optional
- **Decision**: `targetProfileSchema.transport` → optional in `packages/core/src/utils/target-registry.ts`; Docker keeps requiring it in its own profile schema.
- **Rationale**: the envelope is documented as "shape only; the importer validates transport-specific fields". Today it incidentally forces `transport` on every profile. Making it optional is the minimal change and keeps Hub/Agent profiles identical.
- **Alternatives**: a per-importer envelope or a `transport: "https"` filler (rejected: second schema / dead field). Needs ADR-116 Amendment 10 because A5 presents the profile envelope as closed.

## D3 — Agent resolves an optional reference iff the scope carries it
- **Decision**: `agentTargetRefKey(manifest, scope?)`: required reference → key; optional → key only when `scope[key]` is non-null/undefined. Used by Agent executor, Agent credential-test, and Hub `jobGate`. A present-but-blank value fails with the existing `TARGET_RESOLUTION_FAILED` outcome.
- **Rationale**: preserves spec 104 behavior for address-carrying Agent configs (nothing to resolve) and Docker (required) with one function; no new wire fields — the Agent already reads `payload.scope`.
- **Alternatives**: a manifest flag `agentTargetRef` (rejected — duplicates information in scope).

## D4 — No protocol bump; old Agents refused by lockstep
- **Decision**: bump OpenShift manifest `1.7.0 → 1.8.0`; keep `AGENT_PROTOCOL_VERSION = 5`.
- **Rationale**: `agent-session-service` compares each importer's version at hello; an old Agent is rejected at handshake, satisfying FR-009 without a silent ignore. No frame changes.

## D5 — Hub validation of Agent-side IDs
- **Decision**: shape only (existing `targetId` schema: trimmed 1–200). Remove `assertNoHubTargetOnAgent`. Hub-only checks (`assertHubOpenshiftConfig`: exists/enabled/kind) stay `!agentId`-only.
- **Rationale**: Hub never stores Agent profiles (ADR-116 A5). Mirrors Docker.
- **Executor switch**: the form already clears selection and credentials; backend treats a switch as a new connection for the policy (D6) and re-validates credentials as today.

## D6 — Policy
- **Decision**: `assertOpenshiftTargetPolicy` applies to both executors. A typed endpoint on save is accepted only if an existing config keeps the **same executor kind and same endpoint**. `countNonCompliantOpenshiftConfigs` drops the `agentId IS NULL` filter. Audit field `nonCompliantOpenshiftConfigs` is unchanged in name.
- **Rationale**: closes the Agent exemption (US2) with the same grandfathering rules (FR-011). Hub→Agent switch with a typed address is refused as a new connection.

## D7 — Frontend
- **Decision**: with an Agent selected, the connection field offers "Agent registry target ID" (free text, 1–200) beside the typed address (hidden when policy on). Hub target dropdown remains Hub-only. Importer list/detail flag and settings count already driven by `typedOpenshiftEndpoint`; the Agent exemption in `importer-policy.ts` is removed.

## D8 — Credential test
- **Decision**: no new Hub endpoint. The Hub already forwards `scope` to the Agent for Agent credential tests; the Agent preflight (D3) resolves it. Error text uses existing `TARGET_RESOLUTION_FAILED:` prefix with registry-error messages that carry no path or address.
