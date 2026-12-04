import { describe, expect, it } from "vitest";
import type { ContainerInspect } from "../src/mapping.js";
import type { SwarmService } from "../src/swarm.js";
import {
  buildContainerObservedTopology,
  buildNetworkResolver,
  buildSwarmServiceObservedTopology,
} from "../src/topology.js";

const SOURCE = "docker-engine:engine-1";

const networks = [
  { Id: "net-local-id", Name: "app", Scope: "local", Driver: "bridge" },
  { Id: "net-swarm-id", Name: "app", Scope: "swarm", Driver: "overlay" },
  { Id: "net-data-id", Name: "data", Scope: "local", Driver: "bridge" },
  { Id: "net-none-id", Name: "none", Scope: "local", Driver: "null" },
  { Id: "net-host-id", Name: "host", Scope: "local", Driver: "host" },
];

function container(over: Partial<ContainerInspect> = {}): ContainerInspect {
  return {
    Id: "c1",
    Name: "/web",
    State: { Status: "running" },
    Config: { Image: "repo/web:1" },
    NetworkSettings: {
      Networks: {
        data: { NetworkID: "net-data-id" },
      },
    },
    Mounts: [{ Type: "volume", Name: "data-vol", Destination: "/var/lib/app" }],
    ...over,
  };
}

describe("docker observed topology network resolver", () => {
  it("resolves provider network IDs, reference-as-IDs, and unique names exactly", () => {
    const resolver = buildNetworkResolver(networks, SOURCE);

    expect(resolver.resolve("ignored", "net-data-id")?.externalId).toBe(
      `${SOURCE}::network:local:data`,
    );
    expect(resolver.resolve("net-data-id")?.externalId).toBe(
      `${SOURCE}::network:local:data`,
    );
    expect(resolver.resolve("data")?.externalId).toBe(
      `${SOURCE}::network:local:data`,
    );
  });

  it("fails closed for ambiguous names and missing references without guessing scope", () => {
    const resolver = buildNetworkResolver(networks, SOURCE);

    expect(resolver.resolve("app")).toBeNull();
    expect(resolver.resolve("missing")).toBeNull();
    expect(resolver.resolve("anything", "missing-id")).toBeNull();
  });
});

describe("docker container observed topology", () => {
  it("emits engine placement, exact network attachment, and destination-qualified volume mount", () => {
    const result = buildContainerObservedTopology(
      container(),
      SOURCE,
      buildNetworkResolver(networks, SOURCE),
      new Set(["data-vol"]),
    );

    expect(result).toEqual({
      complete: true,
      entries: [
        { type: "RUNS_ON", targetExternalId: SOURCE },
        { type: "ATTACHED_TO", targetExternalId: `${SOURCE}::network:local:data` },
        {
          type: "MOUNTS",
          targetExternalId: `${SOURCE}::volume:data-vol`,
          destination: "/var/lib/app",
        },
      ],
    });
  });

  it("reports placement for stopped containers that still exist on the engine", () => {
    const result = buildContainerObservedTopology(
      container({ State: { Status: "exited" } }),
      SOURCE,
      buildNetworkResolver(networks, SOURCE),
      new Set(["data-vol"]),
    );

    expect(result.complete).toBe(true);
    if (result.complete) {
      expect(result.entries).toContainEqual({ type: "RUNS_ON", targetExternalId: SOURCE });
    }
  });

  it("keeps multiple networks and repeated volume destinations distinguishable", () => {
    const result = buildContainerObservedTopology(
      container({
        NetworkSettings: {
          Networks: {
            "net-data-id": {},
            host: {},
          },
        },
        Mounts: [
          { Type: "volume", Name: "data-vol", Destination: "/data" },
          { Type: "volume", Name: "data-vol", Destination: "/backup" },
        ],
      }),
      SOURCE,
      buildNetworkResolver(networks, SOURCE),
      new Set(["data-vol"]),
    );

    expect(result.complete).toBe(true);
    if (!result.complete) return;
    expect(result.entries).toContainEqual({
      type: "ATTACHED_TO",
      targetExternalId: `${SOURCE}::network:local:data`,
    });
    expect(result.entries).toContainEqual({
      type: "ATTACHED_TO",
      targetExternalId: `${SOURCE}::network:local:host`,
    });
    expect(result.entries).toContainEqual({
      type: "MOUNTS",
      targetExternalId: `${SOURCE}::volume:data-vol`,
      destination: "/data",
    });
    expect(result.entries).toContainEqual({
      type: "MOUNTS",
      targetExternalId: `${SOURCE}::volume:data-vol`,
      destination: "/backup",
    });
  });

  it("ignores bind and tmpfs mounts while admitting provider-generated volume names", () => {
    const result = buildContainerObservedTopology(
      container({
        Mounts: [
          { Type: "bind", Name: "unused", Destination: "/hostish" },
          { Type: "tmpfs", Destination: "/tmp" },
          { Type: "volume", Name: "a1b2c3providergenerated", Destination: "/data" },
        ],
      }),
      SOURCE,
      buildNetworkResolver(networks, SOURCE),
      new Set(["data-vol", "a1b2c3providergenerated"]),
    );

    expect(result.complete).toBe(true);
    if (!result.complete) return;
    expect(result.entries.filter((e) => e.type === "MOUNTS")).toEqual([
      {
        type: "MOUNTS",
        targetExternalId: `${SOURCE}::volume:a1b2c3providergenerated`,
        destination: "/data",
      },
    ]);
  });

  it("omits the entire field for missing, ambiguous, or malformed genuine references", () => {
    const resolver = buildNetworkResolver(networks, SOURCE);
    const cases = [
      container({ NetworkSettings: { Networks: { app: {} } } }),
      container({ NetworkSettings: { Networks: { missing: {} } } }),
      container({ Mounts: [{ Type: "volume", Name: "missing-vol", Destination: "/data" }] }),
      container({ Mounts: [{ Type: "volume", Name: "", Destination: "/data" }] }),
      container({ Mounts: [{ Type: "volume", Name: "data-vol", Destination: "" }] }),
    ];

    for (const inspect of cases) {
      expect(buildContainerObservedTopology(inspect, SOURCE, resolver, new Set(["data-vol"]))).toEqual({
        complete: false,
      });
    }
  });

  it("never infers attachments for a shared container network namespace", () => {
    const result = buildContainerObservedTopology(
      container({
        HostConfig: { NetworkMode: "container:sidecar" },
        NetworkSettings: { Networks: { data: { NetworkID: "net-data-id" } } },
        Mounts: [],
      }),
      SOURCE,
      buildNetworkResolver(networks, SOURCE),
      new Set(),
    );

    expect(result).toEqual({
      complete: true,
      entries: [{ type: "RUNS_ON", targetExternalId: SOURCE }],
    });
  });

  it("admits exact host and user-defined bridge attachments without inferring absent host networking", () => {
    const resolver = buildNetworkResolver(networks, SOURCE);
    const host = buildContainerObservedTopology(
      container({
        HostConfig: { NetworkMode: "host" },
        NetworkSettings: { Networks: { host: { NetworkID: "net-host-id" } } },
        Mounts: [],
      }),
      SOURCE,
      resolver,
      new Set(),
    );
    expect(host).toEqual({
      complete: true,
      entries: [
        { type: "RUNS_ON", targetExternalId: SOURCE },
        { type: "ATTACHED_TO", targetExternalId: `${SOURCE}::network:local:host` },
      ],
    });

    const absentHost = buildContainerObservedTopology(
      container({
        HostConfig: { NetworkMode: "host" },
        NetworkSettings: { Networks: {} },
        Mounts: [],
      }),
      SOURCE,
      resolver,
      new Set(),
    );
    expect(absentHost).toEqual({
      complete: true,
      entries: [{ type: "RUNS_ON", targetExternalId: SOURCE }],
    });
  });

  it("treats none as absence and never infers shared network namespaces", () => {
    const result = buildContainerObservedTopology(
      container({
        NetworkSettings: { Networks: { none: {} } },
        Mounts: [],
      }),
      SOURCE,
      buildNetworkResolver(networks, SOURCE),
      new Set(),
    );

    expect(result).toEqual({
      complete: true,
      entries: [{ type: "RUNS_ON", targetExternalId: SOURCE }],
    });
  });
});

describe("docker swarm service observed topology", () => {
  const service = (targets?: string[]): SwarmService => ({
    ID: "svc1",
    Spec: {
      Name: "web",
      Networks: targets?.map((Target) => ({ Target })),
    },
  });

  it("emits exact service network attachments only", () => {
    const result = buildSwarmServiceObservedTopology(
      service(["net-data-id", "data"]),
      buildNetworkResolver(networks, SOURCE),
    );

    expect(result).toEqual({
      complete: true,
      entries: [
        { type: "ATTACHED_TO", targetExternalId: `${SOURCE}::network:local:data` },
      ],
    });
  });

  it("emits an empty authoritative set when no networks are declared", () => {
    expect(
      buildSwarmServiceObservedTopology(
        service(undefined),
        buildNetworkResolver(networks, SOURCE),
      ),
    ).toEqual({ complete: true, entries: [] });
  });

  it("omits the entire field for ambiguous or missing service network references", () => {
    const resolver = buildNetworkResolver(networks, SOURCE);
    expect(buildSwarmServiceObservedTopology(service(["app"]), resolver)).toEqual({
      complete: false,
    });
    expect(buildSwarmServiceObservedTopology(service(["missing"]), resolver)).toEqual({
      complete: false,
    });
  });
});
