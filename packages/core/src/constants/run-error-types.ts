// Every `errorType` the backend and the Import Agent write on a run or run
// error (spec 119). Anything else (system error codes, unknown agent values)
// is not a recognised type.
export const RUN_ERROR_TYPES = [
  "RUNTIME_ERROR",
  // Asset and importer-contract failures
  "VALIDATION_FAILED",
  "CONTRACT_VIOLATION",
  "ASSET_TOO_LARGE",
  "CONFLICT",
  "SKIPPED",
  // Configuration
  "CONFIG_NOT_FOUND",
  "CONFIG_DELETED",
  // Credentials and secrets
  "CREDENTIAL_NOT_FOUND",
  "CREDENTIAL_REVOKED",
  "CREDENTIAL_MISSING_KEY",
  "CREDENTIAL_KEY_COLLISION",
  "CREDENTIAL_KEY_UNAVAILABLE",
  "CREDENTIAL_KIND_MISMATCH",
  "SECRET_RESOLUTION_FAILED",
  // Targets
  "TARGET_NOT_FOUND",
  "TARGET_DISABLED",
  "TARGET_REQUIRED",
  "TARGET_RESOLUTION_FAILED",
  // Import Agent
  "AGENT_UNAVAILABLE",
  "AGENT_INCOMPATIBLE",
  "AGENT_LOST",
] as const;

export type RunErrorType = (typeof RUN_ERROR_TYPES)[number];
