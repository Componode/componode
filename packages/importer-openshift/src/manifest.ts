import { openshiftConfigSchema } from "./config.js";
import { openshiftTargetProfileSchema } from "./target-profile.js";

// ADR-138 (+ Amendment 1): config-carried connection, no `requiresAgent`.
// Spec 104 (Amendment 9): an OPTIONAL Hub-managed target is the alternative
// to the typed `endpoint` — `targetRefKey` with `targetRefOptional`. Spec 098 (Amendment 3): fifth
// declared-edge carrier — `declaredEdgesConfigKey` activates the backend edge
// pass and the flagged form switch.
export const manifest = {
  name: "openshift",
  label: "OpenShift",
  description:
    "Import OpenShift clusters, Projects, workloads, Routes, volume claims, and optionally Operators, ImageStreams and BuildConfigs.",
  version: "1.8.0",
  implPath: "@componode/importer-openshift/importer",
  reportsSourceIdentity: true,
  autoGroups: "source" as const,
  autoAppGroups: true,
  declaredEdgesConfigKey: "importDeclaredEdges",
  configSchema: openshiftConfigSchema,
  targetRefKey: "targetId",
  targetKind: "OPENSHIFT" as const,
  targetRefOptional: true,
  // Spec 107 / ADR-139: the typed alternative to selecting a target (exclusive with `targetId`).
  targetAlternativeKey: "endpoint",
  targetProfileSchema: openshiftTargetProfileSchema,
  secrets: [
    { key: "token", label: "ServiceAccount token", required: true },
    { key: "caCert", label: "CA certificate (private CA, PEM)", required: false },
    // Spec 103 / ADR-138 Amendment 8: optional, both-or-neither, used only for
    // the hosts listed in `registryCredentialHosts`.
    { key: "registryUsername", label: "Registry username (private-registry SBOMs)", required: false },
    { key: "registryPassword", label: "Registry password or token (private-registry SBOMs)", required: false },
  ],
};
