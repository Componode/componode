// Spec 104 / ADR-122 Amendment 2: discriminator on the Hub-managed target
// registry (`docker_targets.kind`). CHECK constraint is generated from this.
export const HUB_TARGET_KINDS = ["DOCKER", "OPENSHIFT"] as const;

export type HubTargetKind = (typeof HUB_TARGET_KINDS)[number];
