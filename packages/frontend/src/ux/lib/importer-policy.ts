import { typedOpenshiftEndpoint } from "@componode/core";
import type { ImporterConfig } from "@/ux/lib/view-types";

/**
 * Spec 105/106: an OpenShift configuration (Hub-run or Agent-run) that still
 * carries a typed endpoint while the workspace requires registered targets.
 * Derived — the server never stores it and never blocks the run (enforcement
 * is on save).
 */
export function isNonCompliantOpenshift(
  importer: Pick<ImporterConfig, "importerName" | "scope"> & Partial<Pick<ImporterConfig, "agent">>,
  requireOpenshiftTarget: boolean,
): boolean {
  if (!requireOpenshiftTarget || importer.importerName !== "OPENSHIFT") return false;
  return typedOpenshiftEndpoint(importer.scope) !== null;
}

export const NON_COMPLIANT_LABEL = "Typed address — not allowed by workspace policy";
