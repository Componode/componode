// Dashboard attention vocabulary (ADR-142, spec 119). Array order is the
// severity rank, worst first.
export const ATTENTION_KINDS = [
  "FAILED_RUN",
  "PRODUCT_ERROR",
  "INSTANCE_ERROR",
  "INSTANCE_GONE",
  "STALE_SOURCE",
  "OFFLINE_AGENT",
  "CREDENTIAL_EXPIRING",
  "CERTIFICATE_CHANGED",
  "SUNSET_OVERDUE_PRODUCT",
  "SUNSET_OVERDUE_COMPONENT",
] as const;

export type AttentionKind = (typeof ATTENTION_KINDS)[number];
