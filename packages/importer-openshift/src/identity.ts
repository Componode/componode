import { canonicalizeSourceIdentity, qualifyExternalId } from "@componode/core";

export interface IdentityInputs {
  /** `ClusterVersion.spec.clusterID`, when readable. */
  clusterId?: string;
  /** Admin identity pin (config `sourceKey`). */
  sourceKey?: string;
  endpoint: string;
}

/**
 * Source identity (ADR-138 item 5 / Amendment 1): cluster ID, else the admin
 * `sourceKey`, else the canonical API URL. The cluster ID is the only value
 * that survives a URL or DNS change.
 */
export function resolveIdentity(inputs: IdentityInputs): string {
  if (inputs.clusterId) return canonicalizeSourceIdentity(inputs.clusterId);
  if (inputs.sourceKey) return canonicalizeSourceIdentity(inputs.sourceKey);
  return canonicalizeSourceIdentity(inputs.endpoint);
}

export interface ObjectRef {
  kind: string;
  name: string;
  /** Omitted for cluster-scoped objects. */
  project?: string;
}

/** `{identity}::{project}:{kind}/{name}` — cluster-scoped: `{identity}::{kind}/{name}`. */
export function buildExternalId(identity: string, ref: ObjectRef): string {
  const local = ref.project
    ? `${ref.project}:${ref.kind}/${ref.name}`
    : `${ref.kind}/${ref.name}`;
  return qualifyExternalId(identity, local);
}
