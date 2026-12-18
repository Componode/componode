import { typedOpenshiftEndpoint } from "@componode/core";
import type { ImporterConfig } from "@/ux/lib/view-types";

/**
 * Spec 105: a Hub-run OpenShift configuration that still carries a typed
 * endpoint while the workspace requires Hub-managed targets. Derived — the
 * server never stores it and never blocks the run (enforcement is on save).
 */
export function isNonCompliantOpenshift(
  importer: Pick<ImporterConfig, "importerName" | "scope" | "agent">,
  requireOpenshiftTarget: boolean,
): boolean {
  if (!requireOpenshiftTarget || importer.importerName !== "OPENSHIFT" || importer.agent) return false;
  return typedOpenshiftEndpoint(importer.scope) !== null;
}

export const NON_COMPLIANT_LABEL = "Typed address — not allowed by workspace policy";
