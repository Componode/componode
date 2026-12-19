// Spec 104 / ADR-122 Amendment 2 + spec 107 / ADR-139: the Hub-managed target
// kind registry. Built-in kinds are listed here; the DB CHECK on
// `hub_targets.kind` is generated from HUB_TARGET_KINDS (no native enum).
// A new kind = one registry entry + an importer manifest + a CHECK-widening
// migration (docs/importer-development.md "Adding a target kind").
export const HUB_TARGET_KINDS = ["DOCKER", "OPENSHIFT"] as const;

export type BuiltInHubTargetKind = (typeof HUB_TARGET_KINDS)[number];
/** Built-in kinds plus any kind added through {@link registerHubTargetKind}. */
export type HubTargetKind = BuiltInHubTargetKind | (string & {});

export interface HubTargetKindSpec {
  kind: string;
  /** Display name ("Docker"). */
  label: string;
  /** Registry name of the importer whose manifest declares this `targetKind`. */
  importerName: string;
  /** `entity_changes.entityType` written for this kind's audit rows. */
  entityType: string;
  /** Alias route slug (`/<slug>-targets`) for built-in kinds; absent = `/hub-targets` only. */
  urlSlug?: string;
  /** True when a persisted-target test needs a selecting importer config. */
  testRequiresConfig: boolean;
  capabilities: {
    /** Supports the stateless pre-save probe (`POST /hub-targets/probe`). */
    probe: boolean;
  };
}

const KIND_PATTERN = /^[A-Z][A-Z0-9_]{1,39}$/;

const specs = new Map<string, HubTargetKindSpec>();

/** Display labels by kind; kept in step with the registry. */
export const HUB_TARGET_KIND_LABEL: Record<string, string> = {};

export function registerHubTargetKind(spec: HubTargetKindSpec): void {
  if (!KIND_PATTERN.test(spec.kind)) {
    throw new Error(`Invalid hub target kind "${spec.kind}": use UPPER_SNAKE_CASE`);
  }
  const existing = specs.get(spec.kind);
  if (existing) {
    if (JSON.stringify(existing) === JSON.stringify(spec)) return;
    throw new Error(`Hub target kind "${spec.kind}" is already registered with a different spec`);
  }
  specs.set(spec.kind, spec);
  HUB_TARGET_KIND_LABEL[spec.kind] = spec.label;
}

export function getHubTargetKindSpecs(): HubTargetKindSpec[] {
  return [...specs.values()];
}

export function getHubTargetKindSpec(kind: string): HubTargetKindSpec | undefined {
  return specs.get(kind);
}

export function isHubTargetKind(value: unknown): value is HubTargetKind {
  return typeof value === "string" && specs.has(value);
}

registerHubTargetKind({
  kind: "DOCKER",
  label: "Docker",
  importerName: "docker",
  entityType: "docker_target",
  urlSlug: "docker",
  testRequiresConfig: false,
  capabilities: { probe: true },
});
registerHubTargetKind({
  kind: "OPENSHIFT",
  label: "OpenShift",
  importerName: "openshift",
  entityType: "openshift_target",
  urlSlug: "openshift",
  testRequiresConfig: true,
  capabilities: { probe: false },
});
