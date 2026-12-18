import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createImporterRegistry, IMPORTER_PACKAGES } from "@componode/core";

// Spec 097 T028 — the Import Agent runs the OpenShift importer from the same
// importer set as the Hub (ADR-116 lockstep) and, because the connection is
// config-carried (ADR-138 A1), needs no agent-local target registry.

const pkg = (rel: string) =>
  JSON.parse(readFileSync(new URL(rel, import.meta.url), "utf8")) as {
    dependencies: Record<string, string>;
  };

describe("agent importer set — openshift", () => {
  it("lists the openshift importer in the lockstep package set", () => {
    expect(IMPORTER_PACKAGES).toContain("@componode/importer-openshift");
    expect(IMPORTER_PACKAGES).toHaveLength(11);
  });

  it("agent and backend depend on every importer package in the set (handshake parity)", () => {
    for (const rel of ["../package.json", "../../backend/package.json"]) {
      const deps = Object.keys(pkg(rel).dependencies);
      for (const name of IMPORTER_PACKAGES) expect(deps).toContain(name);
    }
  });

  it("resolves the openshift manifest and importer through the agent's registry", async () => {
    const registry = createImporterRegistry(IMPORTER_PACKAGES, (spec) => import(spec));
    const manifest = await registry.getManifest("openshift");
    expect(manifest).toMatchObject({ name: "openshift", version: "1.7.0", reportsSourceIdentity: true });
    // Spec 104: the target reference is optional and Hub-registry only.
    expect(manifest.targetRefKey).toBe("targetId");
    expect(manifest.targetRefOptional).toBe(true);
    expect(manifest.requiresAgent).toBeUndefined();
    const importer = await registry.getImporter("openshift");
    expect(importer.name).toBe("openshift");
    expect(typeof importer.testSecrets).toBe("function");
  });
});
