export const OBSERVED_TOPOLOGY_RELATIONS = [
  "RUNS_ON",
  "ATTACHED_TO",
  "MOUNTS",
] as const;

export type ObservedTopologyRelation =
  (typeof OBSERVED_TOPOLOGY_RELATIONS)[number];
