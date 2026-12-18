import { z } from "zod";
import { listParamsBaseSchema } from "./list-params.js";
import { dockerTargetIdSchema } from "./docker-target.js";

// Spec 104 / ADR-122 Amendment 2: OpenShift Hub-managed targets. The profile
// is validated by the importer's `targetProfileSchema` (strict `{ endpoint }`);
// the envelope is deliberately loose here, exactly like Docker.
export const createOpenshiftTargetSchema = z
  .object({
    targetId: dockerTargetIdSchema,
    label: z.string().trim().min(1).max(100),
    description: z.string().trim().max(1000).optional(),
    profile: z.record(z.string(), z.unknown()),
  })
  .strict();

export const updateOpenshiftTargetSchema = z
  .object({
    label: z.string().trim().min(1).max(100).optional(),
    description: z.string().trim().max(1000).nullable().optional(),
  })
  .strict();

/** A config is required: it supplies the STORED `token`/`caCert` the probe uses. */
export const testOpenshiftTargetSchema = z
  .object({ configId: z.string().uuid() })
  .strict();

export const listOpenshiftTargetsQuerySchema = listParamsBaseSchema
  .extend({
    sort: z.enum(["name", "targetId", "enabled", "createdAt"]).default("name"),
  })
  .strict();

export type CreateOpenshiftTargetInput = z.infer<typeof createOpenshiftTargetSchema>;
export type UpdateOpenshiftTargetInput = z.infer<typeof updateOpenshiftTargetSchema>;
export type TestOpenshiftTargetInput = z.infer<typeof testOpenshiftTargetSchema>;
export type ListOpenshiftTargetsQuery = z.infer<typeof listOpenshiftTargetsQuerySchema>;

export interface OpenshiftTarget {
  id: string;
  kind: "OPENSHIFT";
  targetId: string;
  label: string;
  description: string | null;
  profile: { endpoint: string };
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}
