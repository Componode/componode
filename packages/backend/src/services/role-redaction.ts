/**
 * Run failure text and Import Agent names are ADMIN-only data (ADR-142
 * Amendment 1, spec 118): free text can quote agent names and credential
 * labels, so other roles get a fixed reason derived from the error type.
 * Applied at the route boundary — stored rows are never changed and free
 * text is never searched for names.
 */
import { RUN_ERROR_TYPES } from "@componode/core";
import type { FastifyRequest } from "fastify";
import type { AuthenticatedRequest } from "../plugins/session.js";

export const isAdmin = (req: FastifyRequest): boolean =>
  (req as AuthenticatedRequest).user?.role === "ADMIN";

const PREFIX_REASONS: Array<[string, string]> = [
  ["CREDENTIAL_", "Credential problem"],
  ["SECRET_", "Credential problem"],
  ["AGENT_", "Import Agent problem"],
  ["TARGET_", "Target problem"],
];

const TYPE_REASONS = new Map([
  ["VALIDATION_FAILED", "Invalid data from the importer"],
  ["CONTRACT_VIOLATION", "Invalid data from the importer"],
  ["ASSET_TOO_LARGE", "Invalid data from the importer"],
  ["CONFLICT", "Record conflict"],
  ["CONFIG_DELETED", "Importer configuration removed"],
  ["SKIPPED", "Asset skipped"],
]);

const RECOGNISED = new Set<string>(RUN_ERROR_TYPES);

/**
 * An Import Agent supplies `errorType` as free text, so a non-ADMIN sees only
 * recognised types (spec 119 FR-019).
 */
export const safeErrorType = (errorType: string): string =>
  RECOGNISED.has(errorType) ? errorType : "RUNTIME_ERROR";

export function failureReason(errorType: string | null | undefined): string {
  if (!errorType) return "Import failed";
  errorType = safeErrorType(errorType);
  return (
    TYPE_REASONS.get(errorType) ??
    PREFIX_REASONS.find(([prefix]) => errorType.startsWith(prefix))?.[1] ??
    "Import failed"
  );
}

/** A run row as a non-ADMIN may see it. */
export function redactRun<
  T extends {
    errorType: string | null;
    errorMessage: string | null;
    errorStack: string | null;
    agentName?: string | null;
  },
>(run: T): T {
  return {
    ...run,
    errorType: run.errorType === null ? null : safeErrorType(run.errorType),
    errorMessage: run.errorMessage === null ? null : failureReason(run.errorType),
    errorStack: null,
    ...("agentName" in run ? { agentName: null } : {}),
  };
}

/** A run-error row as a non-ADMIN may see it. */
export function redactRunError<T extends { errorType: string; errorStack?: string | null }>(
  row: T,
): T {
  return {
    ...row,
    errorType: safeErrorType(row.errorType),
    errorMessage: failureReason(row.errorType),
    errorStack: null,
  };
}
