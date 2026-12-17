import { ENVIRONMENTS } from "@componode/core";
import { z } from "zod";

export const DEFAULT_ENVIRONMENT_LABEL = "environment";

// https only, no embedded credentials, no query or fragment: the token is
// sent only to this host and the URL is part of the Source identity
// fallback, so it must never carry secrets (ADR-138 Amendment 1).
function isSafeEndpoint(value: string): boolean {
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      url.username === "" &&
      url.password === "" &&
      url.search === "" &&
      url.hash === ""
    );
  } catch {
    return false;
  }
}

const projectGlobs = z.array(z.string().trim().min(1).max(253)).max(100);

// Unrefined at object level — `testSecrets` parses `.partial()` configs
// (docker/github precedent). There is deliberately no TLS-skip field and no
// target registry key: unknown keys are rejected by `.strict()`.
export const openshiftConfigSchema = z
  .object({
    endpoint: z
      .string()
      .trim()
      .url()
      .refine(isSafeEndpoint, {
        message: "endpoint must be an https:// URL without credentials, query or fragment",
      })
      .describe("OpenShift API server URL (https only), e.g. https://api.cluster.example.com:6443"),
    sourceKey: z
      .string()
      .trim()
      .min(1)
      .optional()
      .describe("Optional identity pin used when the cluster ID cannot be read; takes precedence over the endpoint"),
    projectInclude: projectGlobs
      .default([])
      .describe("Project name globs (`*`, `?`) to import; empty imports all Projects"),
    projectExclude: projectGlobs
      .default([])
      .describe("Project name globs to skip; exclusion wins over inclusion"),
    includeSystemProjects: z
      .boolean()
      .default(false)
      .describe("Also import platform Projects (openshift-*, kube-*, default)"),
    environmentLabel: z
      .string()
      .trim()
      .min(1)
      .max(253)
      .default(DEFAULT_ENVIRONMENT_LABEL)
      .describe("Label key read for environment mapping (object labels first, then its Project's labels)"),
    environmentMap: z
      .record(z.string(), z.enum(ENVIRONMENTS))
      .default({})
      .describe("Map of label value to environment; unmapped values fall back to OTHER"),
    // Opt-out for source-scoped auto ComponentGroups (ADR-129): absent/true
    // maintains the source group and per-Project app groups; false freezes them.
    autoGroup: z
      .boolean()
      .optional()
      .describe(
        "Automatically maintain ComponentGroups for this source and each Project (default true)",
      ),
  })
  .strict();

export type OpenshiftConfig = z.infer<typeof openshiftConfigSchema>;
