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
 * The scope key an Agent must resolve in its local registry: an optional
 * reference is never required on an Agent (the Hub registry is Hub-only).
 */
export function agentTargetRefKey(manifest: TargetRefManifest | null | undefined): string | null {
  if (!manifest || manifest.targetRefOptional) return null;
  return manifest.targetRefKey ?? null;
}
