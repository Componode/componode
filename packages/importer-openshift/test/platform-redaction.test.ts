import { describe, expect, it } from "vitest";
import { baseReplies, runDetailed } from "./pod-fixtures.js";

// Spec 102 FR-009 / SC-004 - canaries seeded into every field a BuildConfig,
// ImageStream or Subscription can carry secrets in must not reach any asset
// or log line.

const CANARY = "CANARY-SECRET-VALUE";

describe("platform objects redaction", () => {
  it("never emits secrets, webhook tokens, env values or Git credentials", async () => {
    const { assets, logs } = await runDetailed(
      baseReplies({
        "/apis/operators.coreos.com/v1alpha1/subscriptions": [
          {
            metadata: { name: "s", namespace: "shop", annotations: { note: CANARY } },
            spec: { name: "pg", config: { env: [{ name: "K", value: CANARY }] } },
            status: { installedCSV: "pg.v1" },
          },
        ],
        "/namespaces/shop/clusterserviceversions/pg.v1": { spec: { version: "1", description: CANARY }, status: { phase: "Succeeded" } },
        "/namespaces/shop/imagestreams": [
          { metadata: { name: "app", annotations: { a: CANARY } }, spec: { tags: [{ name: "t", annotations: { s: CANARY }, from: { kind: "DockerImage", name: "quay.io/a/b:1" } }] }, status: {} },
        ],
        "/namespaces/shop/buildconfigs": [
          {
            metadata: { name: "bc", annotations: { "kubectl.kubernetes.io/last-applied-configuration": CANARY } },
            spec: {
              source: { git: { uri: `https://user:${CANARY}@github.com/a/b.git?token=${CANARY}` }, sourceSecret: { name: CANARY } },
              strategy: {
                type: "Source",
                sourceStrategy: { env: [{ name: "X", value: CANARY }], pullSecret: { name: CANARY }, from: { kind: "ImageStreamTag", name: "app:t" } },
              },
              output: { to: { kind: "ImageStreamTag", name: "app:t" }, pushSecret: { name: CANARY } },
              triggers: [{ type: "GitHub", github: { secret: CANARY } }, { type: "Generic", generic: { secretReference: { name: CANARY } } }],
            },
            status: { lastVersion: 1 },
          },
        ],
      }),
      { importPlatformObjects: true, importDeclaredEdges: true },
      {},
    );
    expect(JSON.stringify(assets)).not.toContain(CANARY);
    expect(JSON.stringify(logs)).not.toContain(CANARY);
    const bc = assets.find((a) => a.resourceType === "BuildConfig")!;
    expect(bc.details?.gitSource).toBe("https://github.com/a/b.git");
  });
});
