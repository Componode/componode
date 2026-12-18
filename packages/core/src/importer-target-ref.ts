import type { HubTargetKind } from "./constants/hub-target-kind.js";
import type { ImporterManifest } from "./importer-registry.js";

type TargetRefManifest = Pick<ImporterManifest, "targetRefKey" | "targetKind" | "targetRefOptional">;

/** Display label for a Hub target kind. */
export const HUB_TARGET_KIND_LABEL: Record<HubTargetKind, string> = {
  DOCKER: "Docker",
  OPENSHIFT: "OpenShift",
};

/** The Hub target kind a manifest's `targetRefKey` points at (absent = DOCKER). */
export function manifestTargetKind(manifest: Pick<ImporterManifest, "targetKind"> | null | undefined): HubTargetKind {
  return manifest?.targetKind ?? "DOCKER";
}

/**
 * True when the manifest's target reference is optional and the config does
 * not carry it, so the Hub skips resolution (spec 104, ADR-138 Amendment 9).
 */
export function isOptionalTargetRefAbsent(manifest: TargetRefManifest, targetId: unknown): boolean {
  return manifest.targetRefOptional === true && (targetId === undefined || targetId === null);
}

/**
 * The scope key an Agent must resolve in its local registry. A required
 * reference is always resolved; an optional one (spec 104) is resolved only
 * when the config scope carries it (spec 106, ADR-138 Amendment 11) — an
 * address-carrying Agent config has nothing to resolve.
 */
export function agentTargetRefKey(
  manifest: TargetRefManifest | null | undefined,
  scope?: Record<string, unknown> | null,
): string | null {
  const key = manifest?.targetRefKey;
  if (!manifest || !key) return null;
  if (!manifest.targetRefOptional) return key;
  const value = scope?.[key];
  return value === undefined || value === null ? null : key;
}

/** Registry name of the OpenShift importer (spec 105 policy applies to it only). */
export const OPENSHIFT_IMPORTER_NAME = "openshift";

/**
 * The typed OpenShift API address carried by a config scope, or null when the
 * scope selects a target / carries none. The single definition of "typed
 * address" shared by the save-time policy and the UI flags (spec 105).
 */
export function typedOpenshiftEndpoint(scope: Record<string, unknown> | null | undefined): string | null {
  const endpoint = scope?.endpoint;
  return typeof endpoint === "string" && endpoint !== "" ? endpoint : null;
}
