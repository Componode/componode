import { z } from "zod";
import { HUB_TARGET_KINDS } from "../constants/hub-target-kind.js";
import { listParamsBaseSchema } from "./list-params.js";
import type { DockerTarget } from "./docker-target.js";
import type { OpenshiftTarget } from "./openshift-target.js";

/**
 * Combined, read-only Hub target list across kinds (spec 104, FR-006).
 * `kind` narrows to one kind; `sort=kind` orders by the discriminator.
 */
export const listHubTargetsQuerySchema = listParamsBaseSchema
  .extend({
    kind: z.enum(HUB_TARGET_KINDS).optional(),
    sort: z.enum(["name", "targetId", "enabled", "createdAt", "kind"]).default("name"),
  })
  .strict();

export type ListHubTargetsQuery = z.infer<typeof listHubTargetsQuerySchema>;

/** A Hub-managed target of either kind, discriminated by `kind`. */
export type HubTarget = DockerTarget | OpenshiftTarget;
