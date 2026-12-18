# Research: OpenShift storage-mount and cluster-placement topology

Ratified in: ADR-136 (Amendment 4) and ADR-138 (Amendment 6), to be written during implementation.

## R1 — Reuse `importObservedTopology`
**Decision**: no new config key. **Rationale**: the backend gates topology writes and visibility on this exact key; one switch means one mental model and zero backend/frontend change. **Alternatives**: separate `importStorageTopology` toggle — rejected: extra surface, and mixed authority per instance would complicate presence semantics.

## R2 — Evidence for MOUNTS
**Decision**: live pods' `spec.volumes[].persistentVolumeClaim.claimName` joined to `containers[]` / `initContainers[]` `volumeMounts[]` by volume name; destination is `mountPath`. **Rationale**: the pod spec is what the cluster actually runs, and it already captures claims created from StatefulSet `volumeClaimTemplates`. **Alternatives**: workload pod template volumes — rejected: misses per-pod claims from templates. Ephemeral/emptyDir/configMap/secret/projected/hostPath volumes are out of the relation model.

## R3 — Claim identity resolution
**Decision**: same-run, same-Project claim names from the already-listed PersistentVolumeClaims; identity via `buildExternalId`. **Rationale**: ADR-136 §4 resolves same-run/same-Source only. **Alternative**: reading PVs — rejected: new permission, not needed.

## R4 — RUNS_ON target and scale-to-zero
**Decision**: always `RUNS_ON` the Cluster component for workloads of a fully-read Project. **Rationale**: placement is a definitional fact of the imported workload (nodes are not imported); aligns with Docker, which always reports engine placement. Mounts follow live pods, so a scaled-to-zero workload reports no mounts (its prior mounts retire). **Alternatives**: per-node `RUNS_ON` — rejected: nodes are not catalog Components.

## R5 — Failure granularity
**Decision**: Project-level degradation as in spec 099 (pod/controller/Service read failure → Project's workloads omit the field); an unresolved mounted claim → only that workload omits, with a marker. **Rationale**: a failed read leaves all pods unknown; an unresolved claim is local to one workload and must not hide others' facts. The Cluster capability marker reports the worst outcome.

## R6 — Editing `importer.ts`
**Decision**: edit the file with a byte-preserving approach (targeted shell/script replacement) because it contains non-UTF-8 bytes that the Edit tool refuses. Do not re-encode the file. First inspect where the invalid bytes are (likely in comments) and note it in the PR.

## R7 — Version
Manifest is already `1.3.0` (spec 100); this feature bumps to `1.4.0`. The pending web/api importer bump is unrelated.

## R8 — Verification of seams (T001)
`observed-topology-normalization.ts` maps `RUNS_ON`/`MOUNTS` to `observed_runs_on_claims`/`observed_mounts_claims` with no target category/provider restriction, and `observed-topology-table.tsx` renders `destination`; no backend or frontend change is needed.

## R6 addendum — encoding (T002)
`packages/importer-openshift/src/importer.ts` has an invalid UTF-8 byte (0x97, a Windows-1252 em dash at offset 14113) and CRLF line endings. It was edited with a byte-preserving Python replace (`surrogateescape`, CRLF kept); the diff touches only intended lines.
