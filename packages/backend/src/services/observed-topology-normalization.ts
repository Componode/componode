import type { DiscoveredObservedTopology } from "@componode/core";

export type ObservedTopologyClaimTable =
  | "observed_runs_on_claims"
  | "observed_attached_to_claims"
  | "observed_mounts_claims";

export const TABLE_BY_RELATION = {
  RUNS_ON: "observed_runs_on_claims",
  ATTACHED_TO: "observed_attached_to_claims",
  MOUNTS: "observed_mounts_claims",
} as const satisfies Record<DiscoveredObservedTopology["type"], ObservedTopologyClaimTable>;

export interface NormalizedClaim {
  relation: DiscoveredObservedTopology["type"];
  table: ObservedTopologyClaimTable;
  targetComponentId: string;
  destination: string | null;
}

export interface NormalizedObservedTopology {
  claims: NormalizedClaim[];
  incomplete: boolean;
}

function normalizeEntryKey(entry: DiscoveredObservedTopology): string {
  return `${entry.type}|${entry.targetExternalId}|${entry.type === "MOUNTS" ? entry.destination : ""}`;
}

/** Normalize one subject's provider-reported set. Exact duplicates collapse,
 * self-references are dropped, and any unresolved target makes the subject
 * incomplete so reconciliation remains fail-closed. */
export function normalizeObservedTopologyEntries(
  entries: DiscoveredObservedTopology[],
  subjectComponentId: string,
  externalIdToComponentId: Map<string, string>,
): NormalizedObservedTopology {
  const deduped = new Map<string, DiscoveredObservedTopology>();
  for (const entry of entries) {
    const key = normalizeEntryKey(entry);
    if (!deduped.has(key)) deduped.set(key, entry);
  }

  const claims: NormalizedClaim[] = [];
  let incomplete = false;
  for (const entry of deduped.values()) {
    const targetComponentId = externalIdToComponentId.get(entry.targetExternalId);
    if (!targetComponentId) {
      incomplete = true;
      continue;
    }
    if (targetComponentId === subjectComponentId) continue;
    claims.push({
      relation: entry.type,
      table: TABLE_BY_RELATION[entry.type],
      targetComponentId,
      destination: entry.type === "MOUNTS" ? entry.destination : null,
    });
  }
  return { claims, incomplete };
}
