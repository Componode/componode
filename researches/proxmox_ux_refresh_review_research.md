# Proxmox importer: UX and contract refresh review

> **Research tracking**
> - **Status:** `awaiting-grilling`
> - **Grilling:** `pending`
> - **Decisions:** none
> - **Implementation:** none
> - **Refreshed by:** none
> - **Superseded by:** none
> - **Next action:** `grill`
> - **Last reviewed:** 2027-01-02
> - **Resolution:** UX and contract review input for the proposed Proxmox importer; identity and completeness contradictions need grilling before specification.

**Purpose:** Review the proposed Proxmox importer as an input to the visual-map and frontend plans, before grilling and specification.

**Scope:** Research only; no importer implementation or ratified decision. Reviewed 2027-01-02 against Componode `5c6610d40eb31b50c4fa2ffadc8150b32ac6d207` and [the merged Proxmox proposal](./proxmox-importer_research.md). Proxmox is not among the eleven registered importer packages in [the current registry](../packages/core/src/importer-registry.ts).

## Assessment

Proxmox is a strong addition for **Virtualization and private infrastructure** discovery. Its principal visual value is showing guest placement and shared infrastructure, alongside the separately curated products that depend on those guests. It is not a source of application call dependencies, guest package inventory, or service availability.

The proposal is substantially more complete than the older Proxmox research it replaces: it includes target routing, Source identity, permission preflight, stopped guests, optional-data degradation, pool grouping, and real-cluster observations. However, identity and completeness decisions remain specification blockers. The assertion “ADR conflicts: none found” is too strong given its proposed merging of distinct VMs and its later cross-Source mapping ambitions.

## Evidence boundary and external checks

The proposal reports two prior verification runs against a 9.2.32 test cluster. **This review did not access that cluster, repeat those experiments, or verify its private API schema.** Endpoint shapes, error codes, CA identity fields, and backup coverage observations marked `[I]`/`[S]` remain reported evidence from that author.

The Proxmox wiki/documentation URLs could not be opened directly with the web tool. Official project documentation mirrored in the Proxmox GitHub organization was accessible:

- The [official FAQ source](https://github.com/proxmox/pve-docs/blob/master/pve-faq.adoc) supports the general lifecycle rationale for targeting the newer major; its lifecycle table identifies 8.x support ending in 2026. This does not verify every endpoint or privilege on 9.0.
- The [official user-management source](https://github.com/proxmox/pve-docs/blob/master/pveum.adoc) documents API tokens, separate privileges, expiration, and ACL inheritance. The intended setup needs both user and token permissions when separation is used. It does not by itself prove that the proposed whole-cluster permission preflight detects every visibility restriction.

Keep 9.0 as a **proposed support floor pending the stated release gate**, not a tested compatibility claim. A small 9.2 fixture does not validate scale, minimum-version behavior, offline nodes, or every optional capability.

## Priority findings

### P0 — Resolve logical Component and Instance identity before UI promises

The proposal's §5 assigns one instance ID from the component identity plus `:instance`. Its §13a then proposes one override-tag Component shared by development and production guests. Those guests would need distinct stable instance external IDs; using the component's ID for both would collide. The Docker precedent explicitly separates logical workload identity from source-qualified physical container instance identity. [Docker identity implementation](../packages/importer-docker/src/identity.ts)

There is also an authority conflict to settle: [ADR-014](./adrs/ADR-014-environment-separate-componentinstance-entity.md) and constitution IV assign multiple distinct source assets considered equivalent by a human to a Component Group. The Proxmox override proposal treats separately identified VMs as one Component. Docker's workload model is a precedent to examine, not automatic authorization to treat every distinct VM as a logical workload instance. Prefer separate guest Components plus grouping until the logical-identity exception is explicitly ratified.

Sharing the string `workload:{id}` with Docker does **not** merge a Proxmox Component with a Docker Component: current upsert matches `category`, `provider`, and `externalId`. A `PROXMOX` VM and `DOCKER` container remain distinct. Do not advertise cross-provider deduplication or a connected VM-to-container path from tag equality alone. [Import upsert](../packages/backend/src/services/import-run-service.ts)

The proposed CA-derived cluster identity, SMBIOS discriminator, and LXC MAC-derived discriminator each need a collision/change policy. A NIC replacement, clone, restore, CA rebuild, or adding/changing `sourceKey` can otherwise create a new identity and detach the user's expected product context. Grilling must choose the identity strategy and migration behavior, including duplicate override tags. Setup should explain the consequences of identity changes without exposing sensitive identifiers unnecessarily.

### P0 — Permission completeness must be proven before retirement

The proposal recognizes that inventory responses may silently omit unauthorized guests. Its permission algorithm (“check every `/vms` or `/pool` path”) is still a hypothesis: ACL inheritance, pool membership, token/user intersection, and per-object restrictions require real fixtures. A successful HTTP response or credential test does not prove a complete inventory.

Make the first implementation fail the run on incomplete mandatory inventory/identity collection, preserving reconciliation safety. Optional guest-agent, address, OS, or backup enrichment failures can carry capability markers, but must not be conflated with missing guest inventory. Show “Import failed; previous catalog evidence retained” and the last successful observation time. A failed run may have encountered or updated data before failure; do not claim transactional rollback of all catalog writes without verifying the actual core semantics.

Explicitly distinguish four results: successful empty authorized scope; failed inventory; successful inventory with degraded optional capability; successful import after an intentional filter narrowing. The last case can retire excluded memberships and deserves visible form copy. Reconciliation ownership stays with core. [Source lifecycle ADR](./adrs/ADR-119-importer-source-identity-and-lifecycle.md)

Offline-node policy is a design tradeoff: the proposed VM identity needs config data that may be inaccessible on an offline node. Failing phase 1 is safer than synthesizing replacements. A future “present but not refreshed” core capability would be separate work, with its own status/freshness semantics and tests.

### P1 — Make power state and backup scope truthful

Use “Reported power state” and “Observed at” in the guest detail/inspector. `RUNNING` does not prove the software inside the VM is healthy; `STOPPED` can be intentional. Under current ADR-112, a directly depended-on stopped guest can affect a product's derived status. Explain that rule; do not present it as measured business availability. [Health ADR](./adrs/ADR-112-product-health-rollup.md)

Mapping unknown provider state to `ERROR` is proposed, not harmless: it can make a product appear operationally failed when observation is uncertain. Grill this explicitly within the existing closed status enum. At minimum preserve the raw allowlisted state and distinguish “unknown reported state” from a confirmed power/runtime failure in the explanation.

The cluster Component itself needs an explicit status rule. Successful API access and quorum are not interchangeable with healthy guests. The proposal's table covers nodes/guests more clearly than this synthetic cluster object.

“Backup coverage” from a configured-job eligibility endpoint should display **Covered by a backup job**, **No configured job found**, or **Unknown / not collected**. It does not prove a recent successful backup, retention, restore testing, or recoverability. Show a timestamp and an eligible-guest denominator; avoid a green “Protected” badge.

### P1 — Use the Infrastructure lens for placement

Recommended investigation: Product → declared guest dependency → guest instance → reported host → other observed guests on that host. Visually preserve the semantic break between declared dependency and observed placement. Host sharing is a troubleshooting lead, not proven impact propagation or a single point of failure.

- `RUNS_ON`, `MOUNTS`, and `ATTACHED_TO` belong only in the observed Infrastructure lens, with Source/run and evidence age.
- A Proxmox guest has no inferred `DEPENDS_ON` on its host solely because it runs there.
- Component-level `COMPUTE` category is appropriate for VMs/nodes; distinguish them using resource type/icon rather than inventing flat categories.
- Pool groups can be valuable expandable map nodes, but access-control grouping is not proof of application composition. Show the group origin and let humans decide product dependencies.
- A future chain from a Proxmox guest to a Docker engine discovered by another Source requires a new cross-Source resolution/curation design. Current topology targets resolve within the same run and Source. Name/IP matching alone is not accepted evidence.

Existing one-hop observed reads can support phase-1 placement in today's table. Graph presentation, shared-target aggregation, and multi-hop exploration require the broader map ADR work. The proposal's “ADR-136 fits as written” is defensible for same-Source emission, not for replacing tables or cross-Source traversal. [ADR-136](./adrs/ADR-136-observed-component-topology.md)

## Proposed importer UX

Use one **Virtualization and private infrastructure** importer category, with coverage tags such as guests, hosts, placement, and optional backup-job coverage. Keep “Proposed” maturity until implementation ships. Provider remains `PROXMOX`; category metadata must not change Component taxonomy.

Setup flow: choose importer → external token/permission guidance → authorized execution route and CA → scope/environment → optional capabilities → review retirement/identity consequences → test → save/run. Reuse the generic Hub Target and credential flows rather than creating a Proxmox-only administration area.

For multiple failover URLs, verify they resolve to the same cluster identity before accepting data into one Source. An ordered endpoint list is an access route, not several Sources. Do not promote hostnames that happen to pass the existing URL guard as a workaround for private-network access; make targets the explicit supported private-network route.

Guest detail and map inspector should show: VM/LXC, raw power-state explanation, environment, node, pool, allowed tags, capacity, optional capability status, last successful observation, Source/run, and safe external-console link. Do not make guests' raw config a general JSON panel.

Fix the research's `DEVELOPMENT` environment-map example to the actual `DEV` enum before spec generation. The optional environment map also needs deterministic precedence for multiple matching tags and an unmatched fallback. [Environment constants](../packages/core/src/constants/environments.ts)

## Performance and API reuse

The proposed provider inventory is unpaginated, but Componode catalog and graph reads should still be server-paginated/bounded. Provider list shape does not justify a fetch-all frontend.

At roughly one config request per guest plus current-status calls for running VMs, provider collection grows linearly. Set response-byte and total-request limits, bounded concurrency, cancellation, timeout, and retry budgets. Budget exhaustion must be a failed/incomplete collection, not a successful truncated inventory that retires unseen guests. Measure hundreds/thousands of guests before committing to polling defaults.

Initial frontend reads should contain small guest summaries. Load evidence details, reverse observed workloads, and optional history on demand; avoid one metrics request per node. Existing Components, Sources, targets, runs, and topology APIs are the first choice. A new provider value/target kind still changes API enums and documentation even if no new endpoint is necessary. Shared-infrastructure graph aggregates belong in generic topology read services, not `/proxmox/dashboard` or a separate provider-specific graph truth.

## Grilling and acceptance gates

1. Ratify guest identity, override behavior, distinct Instance IDs, clone/restore/VMID reuse policy, and Source-key changes.
2. Prove permission completeness with real restricted-user/token and per-guest/pool cases before allowing retirement.
3. Decide offline-node behavior and unknown-state mapping without inventing healthy values.
4. Decide cluster Component/group semantics, pool provenance, and eligible health/backup denominators.
5. Test migration preserves guest identity while changing placement; a replaced guest does not inherit old curated product relationships.
6. Test minimum-version compatibility, CA/failover identity, optional capability failure, resource-budget failure, and source-scoped multi-config behavior.
7. Verify the map exposes actual paths, hidden counts, freshness, keyboard inspection, and factual placement copy. No assumed application dependency or availability appears.

The source proposal's documentation, redaction, and Playwright requirements remain useful. It should proceed to grilling after these identity/completeness contradictions are resolved, not directly to implementation. This review added research documentation only and ran no Proxmox workload or application tests.
