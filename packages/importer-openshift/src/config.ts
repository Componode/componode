import { ENVIRONMENTS } from "@componode/core";
import { z } from "zod";

export const DEFAULT_ENVIRONMENT_LABEL = "environment";

// https only, no embedded credentials, no query or fragment: the token is
// sent only to this host and the URL is part of the Source identity
// fallback, so it must never carry secrets (ADR-138 Amendment 1).
export function isSafeEndpoint(value: string): boolean {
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

// Spec 103 / ADR-138 Amendment 8 - a registry host the optional registry
// credential may be presented to: `host` or `host:port`, nothing else.
const REGISTRY_HOST = /^(?:[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?|\[[0-9A-Fa-f:.]+\])(?::([0-9]{1,5}))?$/;
const validRegistryHost = (h: string): boolean => {
  const port = REGISTRY_HOST.exec(h)?.[1];
  return REGISTRY_HOST.test(h) && (port === undefined || Number(port) <= 65535);
};

const projectGlobs = z.array(z.string().trim().min(1).max(253)).max(100);

// Unrefined base — `testSecrets` parses `.partial()` configs, which Zod
// refuses on object schemas carrying refinements (docker/github precedent).
// There is deliberately no TLS-skip field, no target registry key and no
// registry-credential field: unknown keys are rejected by `.strict()`.
export const openshiftConfigBase = z
  .object({
    // Spec 104 / ADR-138 Amendment 9: exactly one of `endpoint` (config-carried)
    // or `targetId` (Hub-managed target) — enforced by the refine below.
    endpoint: z
      .string()
      .trim()
      .url()
      .refine(isSafeEndpoint, {
        message: "endpoint must be an https:// URL without credentials, query or fragment",
      })
      .optional()
      .describe("OpenShift API server URL (https only), e.g. https://api.cluster.example.com:6443. Leave empty when selecting a Hub-managed target"),
    targetId: z
      .string()
      .trim()
      .min(1)
      .max(200)
      .optional()
      .describe("Registered OpenShift target to connect through instead of typing an API address: a Hub-managed target for Hub-run configurations, or an entry in the Agent's openshift-targets.json for Agent-run ones"),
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
    // Spec 098 / ADR-138 Amendment 3 — pod-image SBOMs. Reads pods (and their
    // owning controllers) for the resolved image digests, then each image's
    // SBOM attestation from its registry (anonymous, or with the spec 103 registry credential).
    includePodImageSbom: z
      .boolean()
      .default(false)
      .describe(
        "Read the SBOM of each container image running in workloads' pods and attach it to the workload's bill of materials. Needs read access to pods, replicasets, replicationcontrollers and jobs, plus network access to the images' registries (anonymous pull, or the optional registry credential for the hosts in registryCredentialHosts)",
      ),
    // Spec 098 / ADR-133 — declared-edge carrier 5. Edge sources are the
    // pod-image SBOM fetch and (spec 100) Route certificate tracking, so the
    // switch requires one of them.
    importDeclaredEdges: z
      .boolean()
      .default(false)
      .describe(
        "Import declared dependencies as catalog edges. Imported dependencies are added to the catalog without review. You can hide any edge later.",
      ),
    // Spec 099 / ADR-136 + ADR-138 Amendment 4 — observed topology carrier 2.
    // The key name is read generically by the backend (write gate + visibility).
    // Spec 101 / ADR-136 Amendment 4 + ADR-138 Amendment 6 add MOUNTS and RUNS_ON
    // under the same switch; no new permission.
    // Spec 103 / ADR-138 Amendment 8 - the hosts the optional registry
    // credential (secrets `registryUsername` / `registryPassword`) may be
    // presented to. Exact match; the credential is never sent anywhere else.
    registryCredentialHosts: z
      .array(
        z
          .string()
          .trim()
          .min(1)
          .max(253)
          .refine(validRegistryHost, "must be a registry host or host:port, without scheme, path, userinfo or wildcard"),
      )
      .max(20)
      .default([])
      .describe(
        "Registry hosts (host or host:port) the registry username and password may be used with when reading image SBOMs. The credential is sent only to these exact hosts. Requires includePodImageSbom and both registry secrets",
      ),
    importObservedTopology: z
      .boolean()
      .default(false)
      .describe(
        "Report observed topology for each workload: the Routes that currently reach it, the volume claims its running pods mount (with mount path), and the cluster it runs on. Reads Services, and the pods and controllers needed to map them to workloads (pods, replicasets, replicationcontrollers, jobs). Does not read Secrets or ConfigMaps.",
      ),
    // Spec 100 / ADR-137 Amendment + ADR-138 Amendment 5 — Route TLS certificates.
    // Reads only the public certificate each Route declares in the Route
    // resource already listed: no extra permission, no private keys, no Secrets,
    // no connection to the Route's host.
    trackRouteCertificates: z
      .boolean()
      .default(false)
      .describe(
        "Record the public certificate each Route declares as a Certificate Component and flag when it changes. Reads only the Route resources already listed: it never reads private keys or Secrets and never connects to the Route's host. Routes that use the router's default certificate or passthrough have none to track.",
      ),
    // Spec 102 / ADR-138 Amendment 7 - Operators, ImageStreams and BuildConfigs.
    // Adds read-only get/list on three more API groups, so it is opt-in.
    importPlatformObjects: z
      .boolean()
      .default(false)
      .describe(
        "Import OpenShift Operators (from Subscriptions), ImageStreams and BuildConfigs, and record which Operator manages a workload and which ImageStream its image came from. Needs read access to the operators.coreos.com, image.openshift.io and build.openshift.io API groups, plus pods and their controllers (replicasets, replicationcontrollers, jobs) to link workloads to ImageStreams. Never reads Secrets, build logs or individual Builds.",
      ),
  })
  .strict();

export const openshiftConfigSchema = openshiftConfigBase
  .refine((c) => (c.endpoint === undefined) !== (c.targetId === undefined), {
    message: "Provide exactly one of endpoint or targetId",
    path: ["targetId"],
  })
  .refine(
  (c) => !c.importDeclaredEdges || c.includePodImageSbom || c.trackRouteCertificates || c.importPlatformObjects,
  {
    message: "Declared-edge import requires the pod-image SBOM inventory, Route certificate tracking or Operators/ImageStreams/BuildConfigs import",
    path: ["importDeclaredEdges"],
  },
);

export type OpenshiftConfig = z.infer<typeof openshiftConfigSchema>;

/** A parsed config whose connection source has been resolved to an address. */
export type ResolvedOpenshiftConfig = OpenshiftConfig & { endpoint: string };
