import { z } from "zod";
import { isHubTargetKind } from "../constants/hub-target-kind.js";
import { listParamsBaseSchema } from "./list-params.js";
import { hubTargetIdSchema } from "./docker-target.js";
import type { DockerTarget } from "./docker-target.js";
import type { OpenshiftTarget } from "./openshift-target.js";

/**
 * Combined, read-only Hub target list across kinds (spec 104, FR-006).
 * `kind` narrows to one kind; `sort=kind` orders by the discriminator.
 */
export const listHubTargetsQuerySchema = listParamsBaseSchema
  .extend({
    kind: z.string().refine((v) => isHubTargetKind(v), { message: "Unknown target kind" }).optional(),
    sort: z.enum(["name", "targetId", "enabled", "createdAt", "kind"]).default("name"),
  })
  .strict();

export type ListHubTargetsQuery = z.infer<typeof listHubTargetsQuerySchema>;

/** A Hub-managed target of either kind, discriminated by `kind`. */
export type HubTarget = DockerTarget | OpenshiftTarget | GenericHubTarget;

/** A target of a kind added after the built-ins (profile is manifest-validated). */
export interface GenericHubTarget {
  id: string;
  kind: string;
  targetId: string;
  label: string;
  description: string | null;
  profile: Record<string, unknown>;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

const hubTargetKindSchema = z.string().refine((v) => isHubTargetKind(v), { message: "Unknown target kind" });
const probeSecretsSchema = z
  .record(z.string().min(1).max(100), z.string().min(1))
  .refine((d) => new TextEncoder().encode(JSON.stringify(d)).length <= 64 * 1024, { message: "Secret payload exceeds 64 KB" });

/** Canonical create body for `POST /hub-targets` (spec 107, ADR-139). */
export const createHubTargetSchema = z
  .object({
    kind: hubTargetKindSchema,
    targetId: hubTargetIdSchema,
    label: z.string().trim().min(1).max(100),
    description: z.string().trim().max(1000).optional(),
    profile: z.record(z.string(), z.unknown()),
  })
  .strict();

export const updateHubTargetSchema = z
  .object({
    label: z.string().trim().min(1).max(100).optional(),
    description: z.string().trim().max(1000).nullable().optional(),
  })
  .strict();

/** `configId` is optional here; the service enforces it for kinds with `testRequiresConfig`. */
export const testHubTargetSchema = z.object({ configId: z.string().uuid().optional() }).strict();

export const probeHubTargetSchema = z
  .object({
    kind: hubTargetKindSchema,
    profile: z.record(z.string(), z.unknown()),
    secrets: probeSecretsSchema.optional(),
    credentialId: z.string().uuid().optional(),
  })
  .strict()
  .refine((v) => !(v.secrets !== undefined && v.credentialId !== undefined), {
    message: "Provide either secrets or credentialId, not both",
  });

export type CreateHubTargetInput = z.infer<typeof createHubTargetSchema>;
export type UpdateHubTargetInput = z.infer<typeof updateHubTargetSchema>;
export type TestHubTargetInput = z.infer<typeof testHubTargetSchema>;
export type ProbeHubTargetInput = z.infer<typeof probeHubTargetSchema>;

/** `GET /hub-targets/kinds` entry. */
export interface HubTargetKindInfo {
  kind: string;
  label: string;
  importerName: string;
  testRequiresConfig: boolean;
  capabilities: { probe: boolean };
  /** JSON Schema of the kind's profile (from the importer manifest). */
  profileSchema: Record<string, unknown> | null;
}
