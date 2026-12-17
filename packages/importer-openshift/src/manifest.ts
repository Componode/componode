import { openshiftConfigSchema } from "./config.js";

// ADR-138 (+ Amendment 1): config-carried connection — no `targetRefKey`,
// `targetProfileSchema`, `declaredEdgesConfigKey` or `requiresAgent`.
export const manifest = {
  name: "openshift",
  label: "OpenShift",
  description:
    "Import OpenShift clusters, Projects, workloads, Routes and volume claims.",
  version: "1.0.0",
  implPath: "@componode/importer-openshift/importer",
  reportsSourceIdentity: true,
  autoGroups: "source" as const,
  autoAppGroups: true,
  configSchema: openshiftConfigSchema,
  secrets: [
    { key: "token", label: "ServiceAccount token", required: true },
    { key: "caCert", label: "CA certificate (private CA, PEM)", required: false },
  ],
};
