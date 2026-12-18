import { describe, expect, it } from "vitest";
import { ClusterRequestError } from "../src/client.js";
import { DB_REF, WEB_REF, baseReplies, entry, runDetailed } from "./pod-fixtures.js";

// Spec 098 / FR-012 - with the pod-image SBOM path on, nothing secret may
// reach a log line, a capability marker, an error, or a yielded asset: not
// the token, a registry credential, a response body, a request query, or
// anything read from a pod spec beyond the image reference.

const TOKEN = "sha256~tok"; // the fixture ServiceAccount token
const BODY = "RESPONSE-BODY-MARKER-9f3a";
const REG_SECRET = "dockerconfig-REGISTRY-PASSWORD-77";
const PODS = "/api/v1/namespaces/shop/pods";
const OPT = { includePodImageSbom: true, importDeclaredEdges: true };
const good = { entries: [entry("pkg:npm/express@4.18.2")], edges: [], marker: { status: "OK" as const } };

function leaks(haystack: unknown, needles: string[]): string[] {
  const text = JSON.stringify(haystack);
  return needles.filter((n) => text.includes(n));
}

describe("pod-image enrichment redaction", () => {
  it("never surfaces cluster error text from a failed pod list", async () => {
    const err = new ClusterRequestError(403, "pods", `forbidden ${BODY} Bearer ${TOKEN}`);
    const { assets, logs } = await runDetailed(baseReplies({ [PODS]: err }), OPT, {});
    expect(leaks({ assets, logs }, [TOKEN, BODY, "Bearer"])).toEqual([]);
  });

  it("never surfaces registry error text, hosts with credentials, or query strings", async () => {
    const boom = new Error(`GET https://user:${REG_SECRET}@registry.internal/v2/x/referrers?token=${REG_SECRET} failed: ${BODY}`);
    const { assets, logs } = await runDetailed(baseReplies(), OPT, { [WEB_REF]: boom, [DB_REF]: good });
    expect(leaks({ assets, logs }, [REG_SECRET, BODY, "user:"])).toEqual([]);
  });

  it("never copies pull secrets, env or command from pod specs into assets", async () => {
    const replies = baseReplies({
      [PODS]: [
        {
          metadata: { name: "web-1", ownerReferences: [{ kind: "ReplicaSet", name: "web-5d", controller: true }] },
          spec: {
            imagePullSecrets: [{ name: REG_SECRET }],
            containers: [
              { name: "c", image: "quay.io/acme/web:1", env: [{ name: "PASSWORD", value: REG_SECRET }], args: [`--token=${REG_SECRET}`] },
            ],
          },
          status: { containerStatuses: [{ name: "c", imageID: WEB_REF }] },
        },
      ],
    });
    const { assets, logs } = await runDetailed(replies, OPT, { [WEB_REF]: good });
    expect(assets.find((a) => a.name === "shop/web")?.bomEntries?.length).toBe(1);
    expect(leaks({ assets, logs }, [REG_SECRET])).toEqual([]);
  });

  it("makes no request for secrets, configmaps, serviceaccounts or imagestreams", async () => {
    const { reader } = await runDetailed(baseReplies(), OPT, { [WEB_REF]: good, [DB_REF]: good });
    for (const p of reader.paths) expect(p).not.toMatch(/secrets|configmaps|serviceaccounts|imagestream|buildconfigs/);
  });

  it("logs only counts and statuses for the enrichment pass", async () => {
    const { logs } = await runDetailed(baseReplies(), OPT, { [WEB_REF]: good, [DB_REF]: good });
    const podLog = logs.find((l) => l[0] === "openshift pod image sbom");
    expect(podLog?.[1]).toEqual({ workloadsWithSbom: 2, degradedProjects: 0, status: "OK" });
    expect(leaks(logs, [WEB_REF, DB_REF, "quay.io"])).toEqual([]);
  });
});

// Spec 101 / FR-010 - mounts and placement never leak what a pod spec holds
// beyond the claim's own identity edge: no mount path, volume name, host path,
// sub-path, ConfigMap or Secret name in logs, markers or details.
describe("storage topology redaction (spec 101)", () => {
  const SECRETS = ["MOUNT-PATH-SECRET-/srv/x", "volname-SECRET-1", "host-SECRET-/etc/shadow", "SUBPATH-SECRET-9", "cm-SECRET-name", "sec-SECRET-name"];
  const replies = baseReplies({
    "/namespaces/shop/persistentvolumeclaims": [{ metadata: { name: "data" }, spec: {} }], "/api/v1/namespaces/shop/services": [],
    [PODS]: [
      {
        metadata: { name: "db-0", ownerReferences: [{ kind: "StatefulSet", name: "db", controller: true }] },
        spec: {
          volumes: [
            { name: "volname-SECRET-1", persistentVolumeClaim: { claimName: "ghost-claim-unresolved" } },
            { name: "h", hostPath: { path: "host-SECRET-/etc/shadow" } },
            { name: "c", configMap: { name: "cm-SECRET-name" } },
            { name: "s", secret: { secretName: "sec-SECRET-name" } },
          ],
          containers: [
            {
              name: "c",
              image: "quay.io/acme/db:1",
              volumeMounts: [
                { name: "volname-SECRET-1", mountPath: "MOUNT-PATH-SECRET-/srv/x", subPath: "SUBPATH-SECRET-9" },
                { name: "h", mountPath: "/h" },
                { name: "c", mountPath: "/c" },
                { name: "s", mountPath: "/s" },
              ],
            },
          ],
        },
        status: { phase: "Running" },
      },
    ],
  });

  it("never surfaces mount paths or volume details in logs, markers or assets (unresolved claim)", async () => {
    const { assets, logs } = await runDetailed(replies, { importObservedTopology: true }, {});
    // The unresolved workload carries only a content-free marker.
    const db = assets.find((a) => a.resourceType === "StatefulSet");
    expect(db?.instances[0]).not.toHaveProperty("observedTopology");
    expect(leaks({ assets, logs }, [...SECRETS, "ghost-claim-unresolved"])).toEqual([]);
  });

  it("reports a resolved mount path only as the topology destination", async () => {
    const ok = baseReplies({
      "/namespaces/shop/persistentvolumeclaims": [{ metadata: { name: "data" }, spec: {} }], "/api/v1/namespaces/shop/services": [],
      [PODS]: [
        {
          metadata: { name: "db-0", ownerReferences: [{ kind: "StatefulSet", name: "db", controller: true }] },
          spec: {
            volumes: [{ name: "volname-SECRET-1", persistentVolumeClaim: { claimName: "data" } }],
            containers: [{ name: "c", volumeMounts: [{ name: "volname-SECRET-1", mountPath: "/var/lib/data", subPath: "SUBPATH-SECRET-9" }] }],
          },
          status: { phase: "Running" },
        },
      ],
    });
    const { assets, logs } = await runDetailed(ok, { importObservedTopology: true }, {});
    expect(leaks({ assets, logs }, ["volname-SECRET-1", "SUBPATH-SECRET-9"])).toEqual([]);
    expect(leaks(logs, ["/var/lib/data"])).toEqual([]);
    expect(JSON.stringify(assets.find((a) => a.resourceType === "StatefulSet")?.instances[0]?.observedTopology)).toContain("/var/lib/data");
  });
});
