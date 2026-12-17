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
