import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { baseReplies, entry, runDetailed, DB_REF, WEB_REF } from "./pod-fixtures.js";

// Spec 098 / SC-005, FR-011 / ADR-138 Consequences - the ClusterRole printed in
// docs/importers/openshift.md must grant every request the importer makes
// (with the opt-ins on) and nothing sensitive. Each capability spec
// re-validates it; this test is that validation.

const GUIDE = fileURLToPath(new URL("../../../docs/importers/openshift.md", import.meta.url));

interface Rule {
  apiGroups: string[];
  resources: string[];
  verbs: string[];
}

function documentedRules(): Rule[] {
  const md = readFileSync(GUIDE, "utf8").replace(/\r\n/g, "\n");
  const start = md.indexOf("kind: ClusterRole\n");
  if (start < 0) throw new Error("ClusterRole block not found in the guide");
  const block = md.slice(start, md.indexOf("\n   ---", start) >= 0 ? md.indexOf("\n   ---", start) : undefined);
  const list = (s: string | undefined) =>
    (s ?? "")
      .split(",")
      // `[""]` is the core API group, so empty strings are meaningful.
      .map((v) => v.trim().replace(/^["']|["']$/g, ""));
  const rules: Rule[] = [];
  const re = /apiGroups:\s*\[([^\]]*)\]\s*\n\s*resources:\s*\[([^\]]*)\]\s*\n\s*verbs:\s*\[([^\]]*)\]/g;
  for (const m of block.matchAll(re)) {
    rules.push({ apiGroups: list(m[1]), resources: list(m[2]), verbs: list(m[3]) });
  }
  return rules;
}

interface Req {
  group: string;
  resource: string;
  verb: "get" | "list";
}

/** Maps an API path to {group, resource, verb}. */
function classify(path: string): Req {
  const clean = path.split("?")[0] as string;
  const core = /^\/api\/v1\/(?:namespaces\/[^/]+\/)?([^/]+)$/.exec(clean);
  if (core) return { group: "", resource: core[1] as string, verb: "list" };
  const grouped = /^\/apis\/([^/]+)\/[^/]+\/(?:namespaces\/[^/]+\/)?([^/]+)(?:\/([^/]+))?$/.exec(clean);
  if (grouped) {
    return { group: grouped[1] as string, resource: grouped[2] as string, verb: grouped[3] ? "get" : "list" };
  }
  throw new Error(`unrecognised request path ${clean}`);
}

const granted = (rules: Rule[], r: Req) =>
  rules.some((rule) => rule.apiGroups.includes(r.group) && rule.resources.includes(r.resource) && rule.verbs.includes(r.verb));

const SENSITIVE = ["secrets", "configmaps", "serviceaccounts", "imagestreamtags", "builds", "*"];

describe("documented ClusterRole (docs/importers/openshift.md)", () => {
  it("grants only get/list and nothing sensitive", () => {
    const rules = documentedRules();
    expect(rules.length).toBeGreaterThan(0);
    for (const rule of rules) {
      for (const v of rule.verbs) expect(["get", "list"]).toContain(v);
      for (const res of rule.resources) expect(SENSITIVE).not.toContain(res);
    }
  });

  it("covers every request an opted-in run makes, and no request targets a sensitive resource", async () => {
    const good = { entries: [entry("pkg:npm/express@4.18.2")], edges: [], marker: { status: "OK" as const } };
    const { reader } = await runDetailed(
      baseReplies({
        // Exercise every list the importer can make.
        "/namespaces/shop/deploymentconfigs": [{ metadata: { name: "legacy" }, spec: { replicas: 1 }, status: {} }],
        "/namespaces/shop/cronjobs": [{ metadata: { name: "nightly" }, spec: { schedule: "* * * * *" } }],
        "/namespaces/shop/routes": [{ metadata: { name: "web" }, spec: { host: "web.apps.example.com" } }],
        "/namespaces/shop/persistentvolumeclaims": [{ metadata: { name: "data" }, spec: {} }],
      }),
      { includePodImageSbom: true, importDeclaredEdges: true },
      { [WEB_REF]: good, [DB_REF]: good },
    );
    const rules = documentedRules();
    const requests = reader.paths.map(classify);
    expect(requests.length).toBeGreaterThan(10);
    // The new, opt-in reads are among them.
    const resources = new Set(requests.map((r) => r.resource));
    for (const r of ["pods", "replicasets", "replicationcontrollers", "jobs"]) expect(resources.has(r)).toBe(true);
    for (const req of requests) {
      expect(SENSITIVE).not.toContain(req.resource);
      expect(granted(rules, req), `${req.verb} ${req.group || "core"}/${req.resource} must be granted`).toBe(true);
    }
  });
  it("covers every request a topology-enabled run makes, including Services (spec 099)", async () => {
    const { reader } = await runDetailed(
      baseReplies({
        "/namespaces/shop/routes": [{ metadata: { name: "web" }, spec: { host: "web.apps.example.com", to: { kind: "Service", name: "web" } } }],
        "/api/v1/namespaces/shop/services": [{ metadata: { name: "web" }, spec: { selector: { app: "web" } } }],
      }),
      { importObservedTopology: true },
      {},
    );
    const rules = documentedRules();
    const requests = reader.paths.map(classify);
    const resources = new Set(requests.map((r) => r.resource));
    for (const r of ["services", "pods", "replicasets", "replicationcontrollers", "jobs"]) expect(resources.has(r)).toBe(true);
    for (const req of requests) {
      expect(SENSITIVE).not.toContain(req.resource);
      expect(granted(rules, req), `${req.verb} ${req.group || "core"}/${req.resource} must be granted`).toBe(true);
    }
  });

  it("makes no Services request unless topology is on (spec 099)", async () => {
    const { reader } = await runDetailed(baseReplies(), { includePodImageSbom: true }, {});
    expect(reader.paths.map(classify).some((r) => r.resource === "services")).toBe(false);
  });

  it("covers every request a Route-certificate run makes with no new permission (spec 100)", async () => {
    const withCerts = {
      "/namespaces/shop/routes": [
        { metadata: { name: "web" }, spec: { host: "web.apps.example.com", tls: { termination: "edge", certificate: "x", key: "k" } } },
      ],
    };
    const off = await runDetailed(baseReplies(withCerts), {}, {});
    const on = await runDetailed(baseReplies(withCerts), { trackRouteCertificates: true }, {});
    expect(on.reader.paths).toEqual(off.reader.paths);
    const rules = documentedRules();
    for (const req of on.reader.paths.map(classify)) {
      expect(SENSITIVE).not.toContain(req.resource);
      expect(granted(rules, req), `${req.verb} ${req.group || "core"}/${req.resource} must be granted`).toBe(true);
    }
  });


  it("covers every request a platform-objects run makes with the three extra groups (spec 102)", async () => {
    const { reader } = await runDetailed(
      baseReplies({
        "/apis/operators.coreos.com/v1alpha1/subscriptions": [
          { metadata: { name: "s", namespace: "shop" }, spec: { name: "pg" }, status: { installedCSV: "pg.v1" } },
        ],
        "/namespaces/shop/clusterserviceversions/pg.v1": { status: { phase: "Succeeded" } },
        "/namespaces/shop/imagestreams": [{ metadata: { name: "app" } }],
        "/namespaces/shop/buildconfigs": [{ metadata: { name: "bc" }, spec: {} }],
      }),
      { importPlatformObjects: true },
      {},
    );
    const rules = documentedRules();
    const requests = reader.paths.map(classify);
    const seen = new Set(requests.map((r) => `${r.group}/${r.resource}/${r.verb}`));
    for (const k of [
      "operators.coreos.com/subscriptions/list",
      "operators.coreos.com/clusterserviceversions/get",
      "image.openshift.io/imagestreams/list",
      "build.openshift.io/buildconfigs/list",
    ]) expect(seen.has(k), k).toBe(true);
    for (const req of requests) {
      expect(SENSITIVE).not.toContain(req.resource);
      expect(granted(rules, req), `${req.verb} ${req.group || "core"}/${req.resource} must be granted`).toBe(true);
    }
  });

  it("makes no operators, image or build request unless importPlatformObjects is on (spec 102)", async () => {
    const { reader } = await runDetailed(baseReplies(), { includePodImageSbom: true, importObservedTopology: true }, {});
    const groups = new Set(reader.paths.map(classify).map((r) => r.group));
    for (const g of ["operators.coreos.com", "image.openshift.io", "build.openshift.io"]) expect(groups.has(g)).toBe(false);
  });
});
