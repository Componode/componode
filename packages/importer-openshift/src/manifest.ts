import { openshiftConfigSchema } from "./config.js";

// ADR-138 (+ Amendment 1): config-carried connection — no `targetRefKey`,
// `targetProfileSchema` or `requiresAgent`. Spec 098 (Amendment 3): fifth
// declared-edge carrier — `declaredEdgesConfigKey` activates the backend edge
// pass and the flagged form switch.
export const manifest = {
  name: "openshift",
  label: "OpenShift",
  description:
    "Import OpenShift clusters, Projects, workloads, Routes, volume claims, and optionally Operators, ImageStreams and BuildConfigs.",
  version: "1.6.0",
  implPath: "@componode/importer-openshift/importer",
  reportsSourceIdentity: true,
  autoGroups: "source" as const,
  autoAppGroups: true,
  declaredEdgesConfigKey: "importDeclaredEdges",
  configSchema: openshiftConfigSchema,
  secrets: [
    { key: "token", label: "ServiceAccount token", required: true },
    { key: "caCert", label: "CA certificate (private CA, PEM)", required: false },
    // Spec 103 / ADR-138 Amendment 8: optional, both-or-neither, used only for
    // the hosts listed in `registryCredentialHosts`.
    { key: "registryUsername", label: "Registry username (private-registry SBOMs)", required: false },
    { key: "registryPassword", label: "Registry password or token (private-registry SBOMs)", required: false },
  ],
};
