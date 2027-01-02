/** Count-only nav cue view models: raw API payloads stay behind mappers. */
export function mapPendingSuggestionCount(result: { total?: number } | undefined): number {
  return result?.total ?? 0;
}

/** The agent statuses the nav cue counts. */
export const AGENT_ATTENTION_STATUSES = "OFFLINE,NEVER_CONNECTED";

export function mapAgentAttentionCount(result: { pagination: { total: number } } | undefined): number {
  return result?.pagination.total ?? 0;
}
