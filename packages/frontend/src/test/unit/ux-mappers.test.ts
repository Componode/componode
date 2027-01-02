import { describe, it, expect } from "vitest";
import {
  mapProduct,
  mapComponent,
  mapComponentInstance,
  mapComponentGroup,
  mapObservedTopology,
  mapProductSupportingInfrastructureSummary,
} from "@/api/mappers/catalog";
import type {
  DigitalProduct,
  Component as ApiComponent,
  ComponentInstance as ApiInstance,
  ComponentWithInstances,
  ComponentGroup as ApiGroup,
} from "@/api/types";

const product: DigitalProduct = {
  id: "p1",
  name: "Checkout",
  slug: "checkout",
  type: "CUSTOMER_FACING",
  lifecycle: "ACTIVE",
  status: "RUNNING",
  criticality: "HIGH",
  description: "Customer checkout flow",
  lobOwnerName: "Retail",
  teamOwnerName: "Payments",
  tags: ["tier-1"],
  links: [{ title: "Repo", url: "https://example.com" }],
  sunsetAt: null,
  consumedByCount: 3,
  completeness: { owner: true, description: true, dependencies: false },
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-02-01T00:00:00Z",
};

const component: ApiComponent = {
  id: "c1",
  name: "Orders DB",
  slug: "orders-db",
  category: "DATABASE",
  provider: "AWS",
  resourceType: "rds:db",
  lifecycle: "ACTIVE",
  componentGroups: [{ id: "g1", name: "Data stores", slug: "data-stores", lifecycle: "ACTIVE" }],
  teamOwnerName: "Payments",
  tags: ["sql"],
  sunsetAt: null,
  instanceCount: 2,
};

const instance: ApiInstance = {
  id: "i1",
  componentId: "c1",
  environment: "PRODUCTION",
  reportedEnvironment: "PRODUCTION",
  environmentOverride: null,
  environmentOverriddenBy: null,
  environmentOverriddenAt: null,
  url: "https://db.example.com",
  region: "us-east-1",
  status: "RUNNING",
  version: "16.4",
  deployedAt: "2026-01-15T00:00:00Z",
  externalId: "arn:aws:rds:db",
  slug: "orders-db-prod",
  lastSeenAt: "2026-02-01T00:00:00Z",
};

describe("mapProduct", () => {
  it("maps a detail product with componentCount from counts", () => {
    const view = mapProduct(product, { componentCount: 24 });
    expect(view.slug).toBe("checkout");
    expect(view.type).toBe("CUSTOMER_FACING");
    expect(view.status).toBe("RUNNING");
    expect(view.componentCount).toBe(24);
    expect(view.completeness).toEqual({ owner: true, description: true, dependencies: false });
  });

  it("falls back safely on nulls and missing facets", () => {
    const bare: DigitalProduct = {
      ...product,
      description: null,
      lobOwnerName: null,
      teamOwnerName: null,
      criticality: null,
      status: null,
      tags: undefined,
      links: undefined,
      completeness: undefined,
      sunsetAt: undefined,
      consumedByCount: undefined,
    };
    const view = mapProduct(bare);
    expect(view.description).toBeNull();
    expect(view.lobOwnerName).toBeNull();
    expect(view.criticality).toBeNull();
    expect(view.status).toBeNull();
    expect(view.tags).toEqual([]);
    expect(view.links).toEqual([]);
    expect(view.sunsetAt).toBeNull();
    expect(view.consumedByCount).toBeUndefined();
    expect(view.completeness).toEqual({ owner: false, description: false, dependencies: false });
    expect(view.componentCount).toBe(0);
  });

  it("narrows unknown enums to neutral fallbacks", () => {
    const weird = { ...product, type: "WIDGET" as string, lifecycle: "ARCHIVED" as string };
    const view = mapProduct(weird);
    expect(view.type).toBe("CUSTOMER_FACING");
    expect(view.lifecycle).toBe("ACTIVE");
  });

  it("takes consumedByCount from the detail derivation, else the list row", () => {
    expect(mapProduct(product, { consumedByCount: 3 }).consumedByCount).toBe(3);
    expect(mapProduct({ ...product, consumedByCount: 7 }).consumedByCount).toBe(7);
  });

  it("takes status from the detail health field, preserving null no-data", () => {
    expect(mapProduct(product, { status: "RUNNING" }).status).toBe("RUNNING");
    expect(mapProduct({ ...product, status: "ERROR" }, { status: null }).status).toBeNull();
  });
});

describe("mapComponent", () => {
  it("maps fields and carries instances when present", () => {
    const withInstances: ComponentWithInstances = {
      ...component,
      externalId: null,
      details: null,
      lastSeenAt: "2026-02-01T00:00:00Z",
      createdAt: "2026-01-01T00:00:00Z",
      updatedAt: "2026-02-01T00:00:00Z",
      instances: [instance],
    };
    const view = mapComponent(withInstances);
    expect(view.instances).toHaveLength(1);
    expect(view.instances[0]?.environment).toBe("PRODUCTION");
    expect(view.componentGroups[0]?.name).toBe("Data stores");
    expect(view.instanceCount).toBe(2);
  });

  it("defaults missing names/tags and null lastSeenAt", () => {
    const bare: ApiComponent = {
      ...component,
      componentGroups: [],
      teamOwnerName: undefined,
      tags: undefined,
      sunsetAt: undefined,
    };
    const view = mapComponent(bare);
    expect(view.componentGroups).toEqual([]);
    expect(view.teamOwnerName).toBeNull();
    expect(view.tags).toEqual([]);
    expect(view.sunsetAt).toBeNull();
    expect(view.instances).toEqual([]);
    expect(view.lastSeenAt).toBeNull();
  });

  it("narrows unknown provider/lifecycle to neutral fallbacks", () => {
    const weird = { ...component, provider: "ORACLE" as string, lifecycle: "ARCHIVED" as string };
    const view = mapComponent(weird);
    expect(view.provider).toBe("OTHER");
    expect(view.lifecycle).toBe("ACTIVE");
  });
});

describe("mapComponentInstance", () => {
  it("maps all fields", () => {
    const view = mapComponentInstance(instance);
    expect(view.environment).toBe("PRODUCTION");
    expect(view.status).toBe("RUNNING");
    expect(view.version).toBe("16.4");
    expect(view.lastSeenAt).toBe("2026-02-01T00:00:00Z");
  });

  it("narrows unknown environment/status and tolerates nulls", () => {
    const weird = {
      ...instance,
      environment: "MOON" as string,
      status: "FLAPPING" as string,
      version: null,
      url: null,
      region: null,
      lastSeenAt: null,
    };
    const view = mapComponentInstance(weird);
    expect(view.environment).toBe("OTHER");
    expect(view.status).toBe("GONE");
    expect(view.version).toBeNull();
    expect(view.lastSeenAt).toBeNull();
  });
});

describe("mapComponentGroup", () => {
  it("maps fields with memberCount", () => {
    const group: ApiGroup = {
      id: "g1",
      name: "Data stores",
      slug: "data-stores",
      description: "Shared stateful components",
      lifecycle: "ACTIVE",
      teamOwnerName: "Payments",
      memberCount: 7,
    };
    const view = mapComponentGroup(group);
    expect(view.slug).toBe("data-stores");
    expect(view.members).toBe(7);
    expect(view.team).toBe("Payments");
  });
});

import {
  mapAgentSession,
  mapCredential,
  mapCredentialStatus,
  mapImportAgent,
  mapImporterConfig,
  mapImportRun,
  mapRunChange,
  mapRunError,
} from "@/api/mappers/operations";

describe("mapImporterConfig", () => {
  const apiConfig = {
    id: "ic1",
    importerName: "github",
    label: "GitHub: componode",
    scope: {},
    secretRefs: [],
    credentialIds: ["cr1"],
    secretRefsDeprecated: false,
    agentId: null,
    agent: null,
    agentIncompatible: false,
    schedule: "0 */6 * * *",
    enabled: true,
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-02-01T00:00:00Z",
  };

  it("maps importer name to Provider and derives scheduleLabel", () => {
    const view = mapImporterConfig(apiConfig, []);
    expect(view.importerName).toBe("GITHUB");
    expect(view.scheduleLabel).toBe("Every 6 hours");
    expect(view.enabled).toBe(true);
    expect(view.history).toEqual([]);
  });

  it("joins credentialIds to a credential label", () => {
    const view = mapImporterConfig(apiConfig, [
      { id: "cr1", label: "prod-ro", slug: "prod-ro" },
    ] as never);
    expect(view.credentialLabel).toBe("prod-ro");
  });

  it("falls back when no credential or schedule", () => {
    const view = mapImporterConfig(
      { ...apiConfig, credentialIds: [], schedule: null },
      [],
    );
    expect(view.credentialLabel).toBe("None");
    expect(view.scheduleLabel).toBe("Manual only");
  });
});

describe("mapImportRun", () => {
  const apiRun = {
    id: "r1",
    configId: "ic1",
    agentId: null,
    agentName: null,
    status: "COMPLETED",
    triggeredBy: "alice",
    startedAt: "2026-02-01T00:00:00Z",
    completedAt: "2026-02-01T00:02:00Z",
    assetsProcessed: 10,
    assetsCreated: 4,
    assetsUpdated: 6,
    instancesOrphaned: 1,
    componentsRetired: 0,
    currentPhase: null,
    cancelRequestedAt: null,
    errorMessage: null,
    errorStack: null,
    errorType: null,
    credentialIds: null,
    createdAt: "2026-02-01T00:00:00Z",
  };

  it("derives durationSec from timestamps", () => {
    const view = mapImportRun(apiRun as never);
    expect(view.durationSec).toBe(120);
    expect(view.status).toBe("COMPLETED");
  });

  it("handles a pending run with no start", () => {
    const view = mapImportRun({
      ...apiRun,
      status: "PENDING",
      startedAt: null,
      completedAt: null,
    } as never);
    expect(view.startedAt).toBeNull();
    expect(view.durationSec).toBeNull();
  });

  it("passes unknown statuses through for the neutral badge fallback", () => {
    const view = mapImportRun({ ...apiRun, status: "WEIRD" } as never);
    expect(view.status).toBe("WEIRD");
  });
});

describe("mapImportAgent", () => {
  const apiAgent = {
    id: "a1",
    name: "edge-1",
    status: "CONNECTED",
    agentVersion: "1.4.0",
    protocolVersion: 2,
    importerVersions: [{ name: "github", version: "1.0.0" }],
    allowedImporters: [],
    maxConcurrentJobs: 2,
    lastSeenAt: "2026-02-01T00:00:00Z",
    revokedAt: null,
    reportedStatus: null,
    lastHeartbeatAt: "2026-02-01T00:05:00Z",
    lastDisconnectReason: null,
    hasCredential: true,
    pendingEnrollment: false,
    boundConfigCount: 3,
    createdAt: "2026-01-01T00:00:00Z",
  };

  it("derives ACTIVE credential state and flattens importer versions", () => {
    const view = mapImportAgent(apiAgent as never);
    expect(view.credentialState).toBe("ACTIVE");
    expect(view.importerVersions).toEqual({ github: "1.0.0" });
    expect(view.boundConfigs).toBe(3);
    expect(view.lastHeartbeatAt).toBe("2026-02-01T00:05:00Z");
  });

  it("derives PENDING_ENROLLMENT when no credential and a token waits", () => {
    const view = mapImportAgent({
      ...apiAgent,
      hasCredential: false,
      pendingEnrollment: true,
    } as never);
    expect(view.credentialState).toBe("PENDING_ENROLLMENT");
  });

  it("derives REVOKED from revokedAt", () => {
    const view = mapImportAgent({
      ...apiAgent,
      revokedAt: "2026-02-02T00:00:00Z",
    } as never);
    expect(view.credentialState).toBe("REVOKED");
  });

  it("wires createdBy and enrollmentExpiresAt from the API (spec 040)", () => {
    const view = mapImportAgent({
      ...apiAgent,
      createdBy: "Ada Admin",
      enrollmentExpiresAt: "2026-02-03T00:00:00Z",
    } as never);
    expect(view.createdBy).toBe("Ada Admin");
    expect(view.enrollmentExpiresAt).toBe("2026-02-03T00:00:00Z");
    // Absent fields map to null — never "" or a fabricated name.
    const bare = mapImportAgent(apiAgent as never);
    expect(bare.createdBy).toBeNull();
    expect(bare.enrollmentExpiresAt).toBeNull();
  });
});

describe("mapRunChange / mapRunError", () => {
  it("maps an entity change to a RunChange row", () => {
    const view = mapRunChange({
      id: "e1",
      entityType: "component",
      entityId: "c1",
      entityName: "payments-db",
      action: "created",
      createdByName: "importer",
      createdAt: "2026-02-01T00:00:00Z",
    } as never);
    expect(view.entityName).toBe("payments-db");
    expect(view.entityKind).toBe("component");
    expect(view.action).toBe("created");
    expect(view.actor).toBe("importer");
  });

  it("falls back to the entity type when entityName is null", () => {
    const view = mapRunChange({
      id: "e1b",
      entityType: "component",
      entityId: "c-deleted",
      entityName: null,
      action: "updated",
      createdByName: "importer",
      createdAt: "2026-02-01T00:00:00Z",
    } as never);
    expect(view.entityName).toBe("component");
  });

  it("maps a run error row", () => {
    const view = mapRunError({
      id: "re1",
      runId: "r1",
      assetExternalId: "gh:componode",
      errorType: "SKIPPED",
      errorMessage: "missing scope",
      createdAt: "2026-02-01T00:00:00Z",
    } as never);
    expect(view.errorMessage).toBe("missing scope");
    expect(view.assetExternalId).toBe("gh:componode");
  });
});

import { mapSession, mapUser } from "@/api/mappers/operations";
import { mapActivityItem, mapAttentionItem, mapCoverage } from "@/api/mappers/dashboard";
import { mapDepComponent, mapProductTopology, mapRelatedProduct } from "@/api/mappers/catalog";
import type { ComponentDepRef, InstanceDepRef, ProductDetail } from "@/api/types";
import { mapSuggestion } from "@/api/mappers/suggestions";

describe("mapUser", () => {
  it("passes through nullable fields as null", () => {
    const view = mapUser({
      id: "u1",
      username: "alice",
      role: "EDITOR",
      displayName: null,
      email: null,
      isActive: true,
      createdAt: "2026-01-01T00:00:00Z",
    } as never);
    expect(view.displayName).toBeNull();
    expect(view.email).toBeNull();
    expect(view.role).toBe("EDITOR");
    expect(view.lastActiveAt).toBeNull();
  });

  it("falls back to VIEWER on an unknown role", () => {
    const view = mapUser({
      id: "u2",
      username: "bob",
      role: "SUPERUSER",
      displayName: "Bob",
      email: "b@x.io",
      isActive: false,
      createdAt: "2026-01-01T00:00:00Z",
    } as never);
    expect(view.role).toBe("VIEWER");
  });
});

describe("mapSession", () => {
  it("maps timestamps, device/ip, and the current marker", () => {
    const view = mapSession(
      {
        id: "s1",
        device: "Chrome · Windows",
        ip: "10.0.0.5",
        current: true,
        createdAt: "2026-01-01T00:00:00Z",
        lastSeenAt: "2026-02-01T00:00:00Z",
        expiresAt: "2026-03-01T00:00:00Z",
      },
      { username: "alice", displayName: "Alice A" },
    );
    expect(view.username).toBe("alice");
    expect(view.displayName).toBe("Alice A");
    expect(view.device).toBe("Chrome · Windows");
    expect(view.location).toBe("10.0.0.5");
    expect(view.current).toBe(true);
  });

  it("renders missing metadata as em-dash placeholders", () => {
    const view = mapSession(
      {
        id: "s2",
        device: null,
        ip: null,
        current: false,
        createdAt: "2026-01-01T00:00:00Z",
        lastSeenAt: "2026-02-01T00:00:00Z",
        expiresAt: "2026-03-01T00:00:00Z",
      },
      { username: "alice", displayName: "Alice A" },
    );
    expect(view.device).toBe("—");
    expect(view.location).toBe("—");
    expect(view.current).toBe(false);
  });
});

describe("mapActivityItem names", () => {
  it("renders entityName when the API provides it", () => {
    const view = mapActivityItem({
      kind: "entity",
      id: "en1",
      entityType: "component",
      entityId: "c1",
      entityName: "payments-db",
      action: "updated",
      changes: { name: "x" },
      createdByName: "admin",
      createdAt: "2026-02-01T00:00:00Z",
    } as never);
    expect(view.entityName).toBe("payments-db");
  });

  it("renders endpoint names on edge rows", () => {
    const view = mapActivityItem({
      kind: "edge",
      id: "ee1",
      edgeType: "DEPENDS_ON_COMPONENT",
      fromEntityType: "digital_product",
      fromEntityId: "p1",
      fromEntityName: "Payments App",
      toEntityType: "component",
      toEntityId: "c1",
      toEntityName: "payments-db",
      action: "added",
      createdByName: "admin",
      createdAt: "2026-02-01T00:00:00Z",
    } as never);
    expect(view.entityName).toBe("Payments App");
    expect(view.summary).toContain("payments-db");
    expect(view.summary).not.toContain("c1");
  });

  it("falls back to kind labels when names are null — never type:id", () => {
    const view = mapActivityItem({
      kind: "edge",
      id: "ee2",
      edgeType: "COMPOSES",
      fromEntityType: "digital_product",
      fromEntityId: "p-gone",
      fromEntityName: null,
      toEntityType: "digital_product",
      toEntityId: "p2",
      toEntityName: null,
      action: "removed",
      createdByName: "admin",
      createdAt: "2026-02-01T00:00:00Z",
    } as never);
    expect(view.entityName).toBe("product");
    expect(view.summary).toContain("product");
    expect(view.summary).not.toContain("p2");
    expect(view.summary).not.toContain(":");
  });
});

describe("mapActivityItem fallback", () => {
  it("unknown action/entityType fall back to other", () => {
    const view = mapActivityItem({
      kind: "entity",
      id: "e9",
      entityType: "mystery",
      entityId: "x",
      action: "teleported",
      changes: null,
      createdByName: "system",
      createdAt: "2026-02-01T00:00:00Z",
    } as never);
    expect(view.action).toBe("other");
    expect(view.entityKind).toBe("other");
  });
});

describe("mapCredential", () => {
  it("maps kind and status without inventing provider fields", () => {
    const c = mapCredential(
      {
        id: "c1",
        slug: "gh-ro",
        label: "GitHub read-only",
        status: "ACTIVE",
        kind: "AGENT_MANAGED",
        keyHints: { token: "env" },
        expiresAt: null,
        lastUsedAt: null,
        updatedBy: "admin",
      },
      3,
    );
    expect(c.kind).toBe("AGENT_MANAGED");
    expect(c.status).toBe("ACTIVE");
    expect(c.usedBy).toBe(3);
    expect(c).not.toHaveProperty("provider");
  });

  it("normalizes unknown status/kind to safe defaults", () => {
    const c = mapCredential({
      id: "c2", slug: "x", label: "x", status: "BOGUS", kind: "BOGUS",
      keyHints: {}, expiresAt: null, lastUsedAt: null,
    });
    expect(c.status).toBe("BOGUS"); // raw pass-through — neutral badge at render
    expect(c.kind).toBe("STORED");
    expect(c.usedBy).toBe(0);
  });
});

describe("mapCredentialStatus", () => {
  it("passes through known statuses, keeps unknowns raw, maps null to a neutral fallback", () => {
    expect(mapCredentialStatus("REVOKED")).toBe("REVOKED");
    expect(mapCredentialStatus("WEIRD")).toBe("WEIRD");
    expect(mapCredentialStatus(null)).toBe("unknown");
  });
});

describe("mapImportRun errorType", () => {
  it("carries failure classification (AGENT_LOST) into the view", () => {
    const r = mapImportRun({
      id: "r1", configId: "c1", agentId: null, agentName: null,
      status: "FAILED", triggeredBy: "admin",
      startedAt: "2026-01-01T00:00:00Z", completedAt: "2026-01-01T00:05:00Z",
      assetsProcessed: 4, assetsCreated: 1, assetsUpdated: 3,
      instancesOrphaned: 0, componentsRetired: 0, currentPhase: null,
      cancelRequestedAt: null, errorMessage: "session dropped",
      errorType: "AGENT_LOST", credentialIds: null, createdAt: "2026-01-01T00:00:00Z",
    } as never);
    expect(r.errorType).toBe("AGENT_LOST");
  });
});

describe("mapAgentSession", () => {
  it("narrows disconnect reasons and falls back for unknowns", () => {
    const s = mapAgentSession({
      id: "s1", agentId: "a1", connectedAt: "2026-01-01T00:00:00Z",
      disconnectedAt: "2026-01-01T01:00:00Z", disconnectReason: "superseded",
      remoteAddress: null, agentVersion: null,
    });
    expect(s.reason).toBe("superseded");
    expect(s.remoteAddress).toBe("—");
    const u = mapAgentSession({
      id: "s2", agentId: "a1", connectedAt: "t", disconnectedAt: null,
      disconnectReason: "bogus_reason", remoteAddress: "10.0.0.1", agentVersion: "1.0.0",
    });
    expect(u.reason).toBeNull();
  });
});

describe("mapSuggestion", () => {
  it("maps staged DEPENDS_ON pairs with confidence banding", () => {
    const s = mapSuggestion({
      id: "sug1",
      product: { name: "Checkout" },
      component: { name: "postgres-db" },
      reason: null,
      score: 0.9,
    } as never);
    expect(s.kind).toBe("DEPENDS_ON");
    expect(s.from).toBe("Checkout");
    expect(s.to).toBe("postgres-db");
    expect(s.confidence).toBeDefined();
  });
});

describe("mapAttentionItem", () => {
  const base = {
    key: "importer:1",
    kind: "FAILED_RUN",
    kinds: ["FAILED_RUN"],
    label: "x",
    detail: null,
    href: "/a",
    at: null,
    failureCount: null,
    owner: null,
    affectedProducts: null,
  } as const;

  it("marks failures destructive, others warning", () => {
    expect(mapAttentionItem({ ...base, kinds: ["FAILED_RUN"] }).tone).toBe("destructive");
    expect(mapAttentionItem({ ...base, kind: "STALE_SOURCE", kinds: ["STALE_SOURCE"] }).tone).toBe("warning");
  });

  it("labels every kind and counts only where the kind counts failures", () => {
    const row = mapAttentionItem({
      ...base,
      kind: "INSTANCE_ERROR",
      kinds: ["INSTANCE_ERROR", "SUNSET_OVERDUE_COMPONENT"],
      failureCount: 1,
    });
    expect(row.kindLabels).toEqual(["Instance error", "Sunset overdue"]);
    expect(row.countLabel).toBe("1 instance in error");
    expect(mapAttentionItem({ ...base, kinds: ["FAILED_RUN"], failureCount: 3 }).countLabel).toBe("3 failed runs");
    expect(mapAttentionItem({ ...base, kinds: ["FAILED_RUN"] }).countLabel).toBeNull();
  });

  it("keeps owner, affected products and the server detail", () => {
    const row = mapAttentionItem({
      ...base,
      kinds: ["FAILED_RUN"],
      detail: "Authentication failed",
      owner: { type: "LOB", name: "Retail" },
      affectedProducts: { total: 5, items: [{ name: "Alpha", slug: "alpha" }] },
    });
    expect(row.detail).toBe("Authentication failed");
    expect(row.owner).toBe("Line of business Retail");
    expect(row.affectedProducts).toEqual({ items: [{ name: "Alpha", slug: "alpha" }], more: 4 });
  });
});

describe("mapCoverage", () => {
  it("keeps numerator and denominator for each facet", () => {
    expect(mapCoverage({
      products: { total: 10, missingOwner: 2, missingDescription: 0, missingDependencies: 5 },
    } as never)).toEqual({
      owner: { n: 8, d: 10 },
      description: { n: 10, d: 10 },
      dependencies: { n: 5, d: 10 },
    });
  });
});

describe("mapDepComponent", () => {
  it("reads the inventory columns from the ref itself (spec 119)", () => {
    const row = mapDepComponent({
      id: "c1", name: "pg", slug: "pg", category: "database", lifecycle: "ACTIVE",
      sources: [{ kind: "DIRECT" }], provider: "AWS", resourceType: "rds", instanceCount: 2,
      componentGroups: [{ name: "data" }], lastSeenAt: "2026-11-01T00:00:00Z",
    } as never);
    expect(row.provider).toBe("AWS");
    expect(row.resourceType).toBe("rds");
    expect(row.instanceCount).toBe(2);
    expect(row.componentGroupName).toBe("data");
    expect(row.lastSeenAt).toBe("2026-11-01T00:00:00Z");
  });
});

describe("mapComponent list enrichment (spec 039)", () => {
  it("passes backend worstStatus + lastSeenAt through; nulls stay null", () => {
    const view = mapComponent({ ...component, worstStatus: "ERROR", lastSeenAt: "2026-10-20T00:00:00Z" });
    expect(view.worstStatus).toBe("ERROR");
    expect(view.lastSeenAt).toBe("2026-10-20T00:00:00Z");
    const bare = mapComponent(component);
    expect(bare.worstStatus).toBeNull();
    expect(bare.lastSeenAt).toBeNull();
  });
});

describe("mapRelatedProduct (spec 059)", () => {
  it("maps enriched related-product fields from the detail read", () => {
    const view = mapRelatedProduct({
      id: "r1",
      name: "Platform X",
      slug: "platform-x",
      type: "PLATFORM",
      lifecycle: "ACTIVE",
      criticality: "HIGH",
      health: { status: "ERROR", perEnv: { PRODUCTION: "ERROR" }, sourceCount: 2 },
      componentCount: 5,
    });
    expect(view).toEqual({
      id: "r1",
      name: "Platform X",
      slug: "platform-x",
      type: "PLATFORM",
      lifecycle: "ACTIVE",
      criticality: "HIGH",
      status: "ERROR",
      componentCount: 5,
    });
  });

  it("keeps null health as no data and defaults absent enrichment", () => {
    const view = mapRelatedProduct({
      id: "r2",
      name: "Bare ref",
      slug: "bare-ref",
      type: "BUSINESS_CAPABILITY",
      lifecycle: "RETIRED",
    });
    expect(view.status).toBeNull();
    expect(view.criticality).toBeNull();
    expect(view.componentCount).toBe(0);
    expect(view.lifecycle).toBe("RETIRED");
  });
});

import { mapComponentRelationships } from "@/api/mappers/catalog";
import type { ComponentRelationshipsResponse } from "@/api/types";

describe("mapComponentRelationships (spec 060)", () => {
  const ref = (slug: string, over: Record<string, unknown> = {}) => ({
    id: `id-${slug}`,
    name: slug,
    slug,
    category: "REPOSITORY",
    provider: "GITHUB",
    resourceType: "repo",
    lifecycle: "ACTIVE",
    ...over,
  });

  const response: ComponentRelationshipsResponse = {
    component: ref("focused"),
    relationships: {
      dependsOn: [ref("dep")],
      dependedOnBy: [],
      sourcesFrom: [],
      sourcedBy: [],
      exposes: [],
      exposedBy: [],
      productDependents: {
        direct: [{ id: "p1", name: "Direct", slug: "direct", type: "PLATFORM", lifecycle: "ACTIVE" }],
        viaGroups: [
          {
            id: "p2",
            name: "Via",
            slug: "via",
            type: "BUSINESS_CAPABILITY",
            lifecycle: "ACTIVE",
            viaGroup: { id: "g1", name: "Group", slug: "group", lifecycle: "RETIRED" },
          },
        ],
      },
      instances: [instance],
    },
    unavailableKinds: ["exposes"],
  };

  it("maps every typed lane, provenance path, and degradation flag", () => {
    const view = mapComponentRelationships(response);
    expect(view.component.slug).toBe("focused");
    expect(view.dependsOn).toHaveLength(1);
    expect(view.productDependents.direct[0]?.type).toBe("PLATFORM");
    expect(view.productDependents.viaGroups[0]?.viaGroup).toEqual({
      id: "g1",
      name: "Group",
      slug: "group",
      lifecycle: "RETIRED",
    });
    expect(view.instances).toHaveLength(1);
    expect(view.instances[0]?.environment).toBe("PRODUCTION");
    expect(view.unavailableKinds).toEqual(["exposes"]);
  });

  it("narrows unknown enums to neutral fallbacks", () => {
    const weird: ComponentRelationshipsResponse = {
      ...response,
      component: ref("weird", { provider: "MARS", lifecycle: "ARCHIVED" }),
    };
    const view = mapComponentRelationships(weird);
    expect(view.component.provider).toBe("OTHER");
    expect(view.component.lifecycle).toBe("ACTIVE");
  });
});

describe("mapProductTopology component dependencies (spec 061)", () => {
  const dep = (
    id: string,
    sources: ComponentDepRef["sources"],
    over: Partial<ComponentDepRef> = {},
  ): ComponentDepRef => ({
    id,
    name: `comp-${id}`,
    slug: `comp-${id}`,
    provider: "OTHER",
    resourceType: "db",
    instanceCount: 0,
    componentGroups: [],
    lastSeenAt: null,
    category: "DATABASE",
    lifecycle: "ACTIVE",
    sources,
    ...over,
  });

  const instance = (
    componentId: string,
    status: string,
  ): InstanceDepRef => ({
    id: `i-${componentId}-${status}`,
    componentId,
    componentName: `comp-${componentId}`,
    environment: "PRODUCTION",
    status,
    region: null,
  });

  const detail = (declared: ComponentDepRef[]): ProductDetail =>
    ({
      product,
      health: null,
      composedBy: [],
      composes: [],
      consumesFrom: [],
      consumedBy: [],
      components: { declared, inherited: [] },
      dependsOnGroups: [],
      instances: { declared: [], inherited: [] },
      counts: { composedBy: 0, composes: 0, components: 0, instances: 0 },
    }) as ProductDetail;

  it("keeps only DIRECT-sourced declared components as topology nodes", () => {
    const view = mapProductTopology(
      detail([
        dep("direct", [{ kind: "DIRECT" }]),
        dep("group-only", [
          { kind: "GROUP", group: { id: "g1", name: "G", slug: "g" } },
        ]),
        dep("inherited-only", [
          { kind: "INHERITED", product: { id: "p2", name: "P", slug: "p" } },
        ]),
        dep("both", [
          { kind: "DIRECT" },
          { kind: "GROUP", group: { id: "g1", name: "G", slug: "g" } },
        ]),
      ]),
    );
    expect(view.dependsOnComponents.map((c) => c.id).sort()).toEqual([
      "both",
      "direct",
    ]);
  });

  it("derives worstStatus from the detail's instances and keeps null as no data", () => {
    const d = detail([dep("ok", [{ kind: "DIRECT" }]), dep("none", [{ kind: "DIRECT" }])]);
    d.instances.declared = [
      instance("ok", "RUNNING"),
      instance("ok", "ERROR"),
      instance("ok", "STOPPED"),
    ];
    const view = mapProductTopology(d, { instances: d.instances.declared });
    expect(view.dependsOnComponents.find((c) => c.id === "ok")?.worstStatus).toBe("ERROR");
    expect(view.dependsOnComponents.find((c) => c.id === "none")?.worstStatus).toBeNull();
  });

  it("preserves RETIRED lifecycle on dependency targets", () => {
    const view = mapProductTopology(
      detail([dep("old", [{ kind: "DIRECT" }], { lifecycle: "RETIRED" })]),
    );
    expect(view.dependsOnComponents[0]?.lifecycle).toBe("RETIRED");
  });

  it("defaults to an empty lane when instances extras are omitted", () => {
    const view = mapProductTopology(detail([dep("x", [{ kind: "DIRECT" }])]));
    expect(view.dependsOnComponents[0]?.worstStatus).toBeNull();
  });
});

describe("mapProductTopology GONE exclusion (spec 061, review)", () => {
  it("never presents GONE as component health", () => {
    const view = mapProductTopology(
      {
        product,
        health: null,
        composedBy: [],
        composes: [],
        consumesFrom: [],
        consumedBy: [],
        components: {
          declared: [
            {
              id: "gone-only",
              name: "gone",
              slug: "gone",
              provider: "OTHER", resourceType: "db", instanceCount: 0, componentGroups: [], lastSeenAt: null,
              category: "DATABASE",
              lifecycle: "ACTIVE",
              sources: [{ kind: "DIRECT" }],
            },
            {
              id: "mixed",
              name: "mixed",
              slug: "mixed",
              category: "DATABASE",
              lifecycle: "ACTIVE",
              sources: [{ kind: "DIRECT" }],
            },
          ],
          inherited: [],
        },
        dependsOnGroups: [],
        instances: {
          declared: [
            { id: "i1", componentId: "gone-only", componentName: "gone", environment: "PRODUCTION", status: "GONE", region: null },
            { id: "i2", componentId: "mixed", componentName: "mixed", environment: "PRODUCTION", status: "GONE", region: null },
            { id: "i3", componentId: "mixed", componentName: "mixed", environment: "DEV", status: "RUNNING", region: null },
          ],
          inherited: [],
        },
        counts: { composedBy: 0, composes: 0, components: 0, instances: 0 },
      } as ProductDetail,
      {
        instances: [
          { id: "i1", componentId: "gone-only", componentName: "gone", environment: "PRODUCTION", status: "GONE", region: null },
          { id: "i2", componentId: "mixed", componentName: "mixed", environment: "PRODUCTION", status: "GONE", region: null },
          { id: "i3", componentId: "mixed", componentName: "mixed", environment: "DEV", status: "RUNNING", region: null },
        ],
      },
    );
    // GONE-only → no data; GONE+RUNNING → RUNNING, not GONE.
    expect(view.dependsOnComponents.find((c) => c.id === "gone-only")?.worstStatus).toBeNull();
    expect(view.dependsOnComponents.find((c) => c.id === "mixed")?.worstStatus).toBe("RUNNING");
  });
});

describe("mapObservedTopology (spec 093)", () => {
  const componentRef = (id: string, over: Record<string, unknown> = {}) => ({
    id,
    name: `${id}-name`,
    slug: `${id}-slug`,
    category: "CONTAINER",
    provider: "DOCKER",
    resourceType: "docker:container",
    lifecycle: "ACTIVE",
    ...over,
  });
  const apiResponse: Parameters<typeof mapObservedTopology>[0] = {
    component: componentRef("focused"),
    direction: "reverse",
    data: [
      {
        relation: "MOUNTS",
        subjectInstance: {
          id: "inst-1",
          componentId: "subject-component",
          slug: "inst-slug",
          externalId: "container-1",
          environment: "PRODUCTION",
          effectiveEnvironment: "STAGING",
          status: "GONE",
        },
        subjectComponent: componentRef("subject-component"),
        targetComponent: componentRef("target-component", { category: "STORAGE", resourceType: "docker:volume" }),
        destination: "/data",
        provenance: [
          {
            sourceId: "src-1",
            sourceLabel: "Engine one",
            importerName: "docker",
            externalIdentity: "engine-one",
            configId: "config-1",
            importRunId: "run-1",
            createdAt: "2026-01-01T00:00:00.000Z",
            lastObservedAt: "2026-01-02T00:00:00.000Z",
          },
          {
            sourceId: "src-2",
            sourceLabel: null,
            importerName: "docker",
            externalIdentity: "engine-two",
            configId: null,
            importRunId: null,
            createdAt: "2026-01-01T00:00:00.000Z",
            lastObservedAt: "2026-01-04T00:00:00.000Z",
          },
        ],
      },
    ],
    pagination: { page: 2, pageSize: 25, total: 31, pageCount: 2, hasNext: false },
    visibility: { hiddenClaimCount: 4 },
  };

  it("preserves topology facts, provenance, pagination, hidden count, and computes stable row identity/freshness", () => {
    const view = mapObservedTopology(apiResponse);
    expect(view.direction).toBe("reverse");
    expect(view.pagination).toEqual(apiResponse.pagination);
    expect(view.hiddenClaimCount).toBe(4);
    expect(view.rows).toHaveLength(1);
    const mapped = view.rows[0]!;
    expect(mapped.key).toBe("MOUNTS|inst-1|target-component|/data");
    expect(mapped.relation).toBe("MOUNTS");
    expect(mapped.destination).toBe("/data");
    expect(mapped.subjectInstance.status).toBe("GONE");
    expect(mapped.subjectInstance.environment).toBe("STAGING");
    expect(mapped.subjectComponent.slug).toBe("subject-component-slug");
    expect(mapped.targetComponent.slug).toBe("target-component-slug");
    expect(mapped.provenance).toHaveLength(2);
    expect(mapped.latestObservedAt).toBe("2026-01-04T00:00:00.000Z");
  });
});


describe("mapProductSupportingInfrastructureSummary (spec 094)", () => {
  it("maps product identity, totals, include-gone mode, zero counts, hidden counts, and keyed component entries", () => {
    const view = mapProductSupportingInfrastructureSummary({
      product: { id: "p1", name: "Shop", slug: "shop" },
      includeGone: true,
      scope: {
        reachableComponentCount: 2,
        componentsWithVisibleSupport: 1,
        componentsWithoutVisibleSupport: 1,
        hiddenClaimCount: 5,
      },
      components: [
        {
          component: {
            id: "c1", name: "API", slug: "api", category: "SERVICE", provider: "AWS", resourceType: "ecs:service", lifecycle: "ACTIVE",
          },
          depSources: [{ kind: "DIRECT" }],
          visibleTargetCount: 2,
          hiddenClaimCount: 3,
        },
        {
          component: {
            id: "c2", name: "Worker", slug: "worker", category: "CONTAINER", provider: "DOCKER", resourceType: "docker:container", lifecycle: "ACTIVE",
          },
          depSources: [{ kind: "INHERITED", product: { id: "p2", name: "Core", slug: "core" } }],
          visibleTargetCount: 0,
          hiddenClaimCount: 2,
        },
      ],
    });
    expect(view.product.slug).toBe("shop");
    expect(view.includeGone).toBe(true);
    expect(view.reachableComponentCount).toBe(2);
    expect(view.componentsWithVisibleSupport).toBe(1);
    expect(view.componentsWithoutVisibleSupport).toBe(1);
    expect(view.hiddenClaimCount).toBe(5);
    expect(view.byComponentId.get("c1")).toEqual({ componentId: "c1", depSources: [{ kind: "DIRECT" }], visibleTargetCount: 2, hiddenClaimCount: 3 });
    expect(view.byComponentId.get("c2")?.visibleTargetCount).toBe(0);
  });
});

import { importerProvider } from "@/api/mappers/operations";
import { IMPORTER_NAMES, PROVIDER_META } from "@/ux/lib/domain";

describe("openshift importer wiring (spec 097)", () => {
  it("maps the openshift importer to the OPENSHIFT provider with a label", () => {
    expect(importerProvider("openshift")).toBe("OPENSHIFT");
    expect(PROVIDER_META.OPENSHIFT).toEqual({ label: "OpenShift", short: "OCP" });
    expect(IMPORTER_NAMES).toContain("openshift");
  });
});
