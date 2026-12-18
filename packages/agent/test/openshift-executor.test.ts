import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  createImporterRegistry,
  IMPORTER_PACKAGES,
  type DiscoveredAsset,
  type Importer,
  type ImporterRegistry,
} from "@componode/core";
import { JobExecutor } from "../src/executor.js";
import type { AgentLog } from "../src/secrets.js";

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
    expect(manifest).toMatchObject({ name: "openshift", version: "1.8.0", reportsSourceIdentity: true });
    // Spec 104: the target reference is optional and Hub-registry only.
    expect(manifest.targetRefKey).toBe("targetId");
    expect(manifest.targetRefOptional).toBe(true);
    expect(manifest.requiresAgent).toBeUndefined();
    const importer = await registry.getImporter("openshift");
    expect(importer.name).toBe("openshift");
    expect(typeof importer.testSecrets).toBe("function");
  });
});

// Spec 106 / ADR-138 Amendment 11 — an Agent-run OpenShift config may carry
// `targetId`, resolved from the Agent's own `openshift-targets.json`.
describe("JobExecutor — openshift Agent-local target registry (spec 106)", () => {
  const runId = "018c5e60-0000-7000-8000-0000000000cc";
  const manifest = { targetRefKey: "targetId", targetRefOptional: true };
  const asset = {
    name: "a", category: "SOFTWARE", provider: "OPENSHIFT",
    resourceType: "t", externalId: "e1", instances: [],
  } as unknown as DiscoveredAsset;

  function makeExec(secretsDir: string, run?: (ctx: any) => void) {
    const frames: Array<{ type: string; payload: any }> = [];
    const importer = {
      name: "openshift",
      run: async function* (_c: unknown, _s: unknown, ctx: any) {
        run?.(ctx);
        yield asset;
      } as unknown as Importer["run"],
    } as Importer;
    const registry = {
      getManifests: vi.fn(async () => []),
      getManifest: vi.fn(async () => manifest),
      getConfigSchema: vi.fn(),
      getImporter: vi.fn(async () => importer),
    } as unknown as ImporterRegistry;
    const log = { debug() {}, info() {}, warn() {}, error() {} } as unknown as AgentLog;
    const exec = new JobExecutor({
      registry,
      maxJobs: 1,
      log,
      send: (type: string, payload: unknown) => frames.push({ type, payload: payload as any }),
      secretsDir,
    });
    return { exec, frames, ofType: (t: string) => frames.filter((f) => f.type === t) };
  }

  async function waitFor(pred: () => boolean) {
    const start = Date.now();
    while (!pred()) {
      if (Date.now() - start > 2000) throw new Error("waitFor timeout");
      await new Promise((r) => setTimeout(r, 5));
    }
  }

  function withDir(fn: (dir: string) => Promise<void>) {
    const dir = mkdtempSync(join(tmpdir(), "ocp-reg-"));
    return fn(dir).finally(() => rmSync(dir, { recursive: true, force: true }));
  }

  it("resolves a registry entry and exposes it through resolveTarget", () =>
    withDir(async (dir) => {
      writeFileSync(
        join(dir, "openshift-targets.json"),
        JSON.stringify({ version: 1, targets: { "prod-ocp": { endpoint: "https://api.example.com:6443" } } }),
      );
      let resolved: unknown;
      const { exec, ofType } = makeExec(dir, (ctx) => {
        resolved = ctx.resolveTarget("prod-ocp");
      });
      await exec.handleJobAssign(runId, { importerName: "openshift", scope: { targetId: "prod-ocp" } });
      await waitFor(() => ofType("run.complete").length === 1);
      expect(ofType("job.ack")[0]!.payload.accepted).toBe(true);
      expect(resolved).toEqual({ endpoint: "https://api.example.com:6443" });
    }));

  it("never sends the resolved address back to the Hub in any frame (SC-004)", () =>
    withDir(async (dir) => {
      writeFileSync(
        join(dir, "openshift-targets.json"),
        JSON.stringify({ version: 1, targets: { "prod-ocp": { endpoint: "https://secret-route.internal.example:6443" } } }),
      );
      const { exec, frames, ofType } = makeExec(dir, (ctx) => {
        ctx.resolveTarget("prod-ocp");
      });
      await exec.handleJobAssign(runId, { importerName: "openshift", scope: { targetId: "prod-ocp" } });
      await waitFor(() => ofType("run.complete").length === 1);
      expect(JSON.stringify(frames)).not.toContain("secret-route.internal.example");
    }));

  it.each([
    ["unknown id", (dir: string) => writeFileSync(join(dir, "openshift-targets.json"), JSON.stringify({ version: 1, targets: {} }))],
    ["absent file", () => {}],
    ["invalid JSON", (dir: string) => writeFileSync(join(dir, "openshift-targets.json"), "{nope")],
    ["malformed envelope", (dir: string) => writeFileSync(join(dir, "openshift-targets.json"), JSON.stringify({ version: 9 }))],
  ])("fails closed with TARGET_RESOLUTION_FAILED for %s, leaking no path or address", (_n, setup) =>
    withDir(async (dir) => {
      setup(dir);
      const { exec, ofType } = makeExec(dir);
      await exec.handleJobAssign(runId, { importerName: "openshift", scope: { targetId: "prod-ocp" } });
      const ack = ofType("job.ack")[0]!.payload;
      expect(ack.accepted).toBe(false);
      expect(ack.reason).toMatch(/^TARGET_RESOLUTION_FAILED/);
      expect(ack.reason).not.toContain(dir);
      expect(ack.reason).not.toContain("https://");
    }));

  it("fails a blank targetId closed", () =>
    withDir(async (dir) => {
      const { exec, ofType } = makeExec(dir);
      await exec.handleJobAssign(runId, { importerName: "openshift", scope: { targetId: "  " } });
      expect(ofType("job.ack")[0]!.payload.reason).toMatch(/^TARGET_RESOLUTION_FAILED/);
    }));

  it("still runs an address-carrying config with no registry file", () =>
    withDir(async (dir) => {
      const { exec, ofType } = makeExec(dir);
      await exec.handleJobAssign(runId, {
        importerName: "openshift",
        scope: { endpoint: "https://api.example.com:6443" },
      });
      await waitFor(() => ofType("run.complete").length === 1);
      expect(ofType("job.ack")[0]!.payload.accepted).toBe(true);
    }));
});
