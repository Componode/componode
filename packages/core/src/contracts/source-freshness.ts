import type { SourceFreshnessState } from "../constants/source-freshness.js";

export interface SourceFreshness {
  state: SourceFreshnessState;
  lastCompletedRunAt: string | null;
}
