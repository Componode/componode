import { describe, it, expect } from "vitest";
import { collectionScopeSchema } from "../../src/schemas/importer-config.js";

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

function scope(instanceExtra: Record<string, unknown> = {}, scopeExtra: Record<string, unknown> = {}) {
  return {
    sourceKey: uuid(1),
    components: [
      {
        componentKey: uuid(2),
        name: "Shop",
        instances: [
          {
            instanceKey: uuid(3),
            environment: "PRODUCTION",
            url: "https://shop.example.com",
            check: { checkKey: uuid(4), name: "Shop check" },
            ...instanceExtra,
          },
        ],
      },
    ],
    ...scopeExtra,
  };
}

describe("collection scope — TLS certificate tracking (ADR-137)", () => {
  it("parses legacy scopes without trackTlsCertificate or importDeclaredEdges", () => {
    expect(collectionScopeSchema.safeParse(scope()).success).toBe(true);
  });

  it("accepts optional boolean trackTlsCertificate per instance", () => {
    expect(collectionScopeSchema.safeParse(scope({ trackTlsCertificate: false })).success).toBe(true);
    expect(collectionScopeSchema.safeParse(scope({ trackTlsCertificate: true })).success).toBe(true);
    expect(collectionScopeSchema.safeParse(scope({ trackTlsCertificate: "yes" })).success).toBe(false);
  });

  it("accepts optional boolean importDeclaredEdges on the collection", () => {
    expect(collectionScopeSchema.safeParse(scope({}, { importDeclaredEdges: false })).success).toBe(true);
    expect(collectionScopeSchema.safeParse(scope({}, { importDeclaredEdges: "no" })).success).toBe(false);
  });

  it("still rejects unknown fields", () => {
    expect(collectionScopeSchema.safeParse(scope({ bogus: 1 })).success).toBe(false);
    expect(collectionScopeSchema.safeParse(scope({}, { bogus: 1 })).success).toBe(false);
  });
});
