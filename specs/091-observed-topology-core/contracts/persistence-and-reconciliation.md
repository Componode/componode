# Contract: Persistence and reconciliation behavior

## Tables

Three typed tables persist current claims:

- `observed_runs_on_claims`
- `observed_attached_to_claims`
- `observed_mounts_claims` (adds `destination`)

No polymorphic edge table and no reuse of curated/importer-declared component-edge junctions.

## Completion pass

Input:

- source id and run id;
- whether the run config enabled `importObservedTopology`;
- subject declarations collected from valid yielded assets;
- the run's externalId→componentId map.

Behavior:

1. Delete the Source's claims whose subject instance lacks a current active membership for this run.
2. If writes are disabled, stop after disappearance deletion.
3. For each authoritative subject declaration:
   - dedupe exact entries;
   - resolve targets strictly inside the run;
   - drop self-references;
   - if any genuine target is unresolved, preserve all prior rows for that subject;
   - otherwise upsert current rows and delete absent prior rows for that subject+Source.
4. Empty authoritative sets delete all rows for that subject+Source.
5. Return structured counts for inserted/refreshed/retired/skipped/incomplete observations.

## Provenance

Rows retain `sourceId`, latest `importRunId`, `createdAt`, and `lastObservedAt`. Re-reporting an unchanged row updates latest provenance without resetting creation time. No human activity-feed entries are written.

## Failure boundaries

The pass is invoked only on completed-run paths. It is not invoked for failed, cancelled, interrupted, or lost-agent runs. The pass uses a transaction so a processing failure cannot leave a half-written replacement set.

## Multi-source behavior

Source is part of claim identity. Two Sources can independently corroborate the same logical fact. Reads may group exact visible corroboration but must retain all visible provenance and must never merge different subject instances merely because they share a parent Component.
