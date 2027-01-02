// Derived Source freshness (ADR-142 d3, spec 119). Never stored, never a
// health input.
export const SOURCE_FRESHNESS_STATES = [
  "FRESH",
  "STALE",
  "UNSCHEDULED",
  "NEVER_IMPORTED",
  "UNMONITORED",
] as const;

export type SourceFreshnessState = (typeof SOURCE_FRESHNESS_STATES)[number];
