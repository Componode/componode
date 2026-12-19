import { z } from "zod";
import { isSafeEndpoint } from "./config.js";

// Spec 104 / ADR-122 Amendment 2 + ADR-138 Amendment 9: the non-secret route
// of a Hub-managed OpenShift target — the cluster API address and nothing
// else. The ServiceAccount token and optional CA certificate stay credentials
// on the importer configuration.
export const openshiftTargetProfileSchema = z
  .object({
    endpoint: z
      .string()
      .trim()
      .max(2048)
      .url()
      .refine(isSafeEndpoint, {
        message: "endpoint must be an https:// URL without credentials, query or fragment",
      })
      // Spec 107: the generated target form reads title/description from the JSON Schema.
      .meta({
        title: "Cluster API address",
        description:
          "https only, e.g. https://api.cluster.example.com:6443. The ServiceAccount token and optional CA certificate are stored credentials linked on the importer configuration.",
      }),
  })
  .strict();

export type OpenshiftTargetProfile = z.infer<typeof openshiftTargetProfileSchema>;
