import type { DiscoveredObservedTopology } from "@componode/core";
import { qualifyExternalId } from "@componode/core";
import type { NetworkInspect } from "./infra.js";
import type { ContainerInspect } from "./mapping.js";
import type { SwarmService } from "./swarm.js";

export interface NetworkTopologyTarget {
  externalId: string;
  id?: string;
  name: string;
  scope: string;
  driver?: string | null;
}

export interface NetworkResolver {
  resolve(reference: string | undefined, networkId?: string): NetworkTopologyTarget | null;
}

export type ObservedTopologyBuild =
  | { complete: true; entries: DiscoveredObservedTopology[] }
  | { complete: false };

function networkName(network: NetworkInspect) {
  return network.Name ?? network.Id ?? "";
}

function networkScope(network: NetworkInspect) {
  return network.Scope ?? "local";
}

export function networkExternalId(network: NetworkInspect, sourceIdentity: string) {
  return qualifyExternalId(
    sourceIdentity,
    `network:${networkScope(network)}:${networkName(network)}`,
  );
}

// Exact same-run network identity resolution. Names are only meaningful
// within a scope, so a name reference is accepted only when the run's
// inventory contains exactly one network with that name. Provider IDs are
// in-memory evidence only — never topology qualifiers or emitted details.
export function buildNetworkResolver(
  networks: NetworkInspect[],
  sourceIdentity: string,
): NetworkResolver {
  const targets = networks.map((network) => ({
    externalId: networkExternalId(network, sourceIdentity),
    id: network.Id,
    name: networkName(network),
    scope: networkScope(network),
    driver: network.Driver,
  }));
  const byId = new Map<string, NetworkTopologyTarget[]>();
  const byName = new Map<string, NetworkTopologyTarget[]>();
  const add = (map: Map<string, NetworkTopologyTarget[]>, key: string | undefined, target: NetworkTopologyTarget) => {
    if (!key) return;
    const rows = map.get(key) ?? [];
    rows.push(target);
    map.set(key, rows);
  };
  for (const target of targets) {
    add(byId, target.id, target);
    add(byName, target.name, target);
  }
  const unique = (rows: NetworkTopologyTarget[] | undefined) => {
    const ids = new Set((rows ?? []).map((r) => r.externalId));
    return ids.size === 1 ? (rows ?? [])[0]! : null;
  };

  return {
    resolve(reference, networkId) {
      if (networkId) {
        return unique(byId.get(networkId));
      }
      if (!reference) return null;
      return unique(byId.get(reference)) ?? unique(byName.get(reference));
    },
  };
}

function dedupe(entries: DiscoveredObservedTopology[]) {
  const seen = new Set<string>();
  const out: DiscoveredObservedTopology[] = [];
  for (const entry of entries) {
    const key = JSON.stringify(entry);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(entry);
  }
  return out;
}

const incomplete = (): ObservedTopologyBuild => ({ complete: false });
const complete = (entries: DiscoveredObservedTopology[]): ObservedTopologyBuild => ({
  complete: true,
  entries: dedupe(entries),
});

function isNegativeNetwork(target: NetworkTopologyTarget) {
  return target.name === "none" || target.driver === null || target.driver === "null";
}

function attachmentEntries(
  references: Array<{ reference?: string; networkId?: string }>,
  resolver: NetworkResolver,
): { complete: boolean; entries: DiscoveredObservedTopology[] } {
  const entries: DiscoveredObservedTopology[] = [];
  for (const item of references) {
    // Docker's special `none` network is negative networking state, not a
    // topology target; skip it before resolution even if the engine models
    // it as a network object.
    if (item.reference === "none") continue;
    const target = resolver.resolve(item.reference, item.networkId);
    if (!target) return { complete: false, entries: [] };
    if (isNegativeNetwork(target)) continue;
    entries.push({ type: "ATTACHED_TO", targetExternalId: target.externalId });
  }
  return { complete: true, entries };
}

// Container carrier matrix: exactly one engine placement fact plus actual
// network/volume facts. Bind/tmpfs mounts and unsupported network modes are
// outside the initial relation model and emit nothing. Any genuine supported
// reference that cannot be resolved exactly makes the whole subject
// non-authoritative, preserving prior core claims.
export function buildContainerObservedTopology(
  inspect: ContainerInspect,
  sourceIdentity: string,
  resolver: NetworkResolver,
  sameRunVolumeNames: ReadonlySet<string>,
): ObservedTopologyBuild {
  const entries: DiscoveredObservedTopology[] = [
    { type: "RUNS_ON", targetExternalId: sourceIdentity },
  ];

  const sharesNetworkNamespace = inspect.HostConfig?.NetworkMode?.startsWith("container:") ?? false;
  const attachments = sharesNetworkNamespace
    ? { complete: true, entries: [] }
    : attachmentEntries(
        Object.entries(inspect.NetworkSettings?.Networks ?? {}).map(([reference, value]) => ({
          reference,
          networkId: typeof value?.NetworkID === "string" ? value.NetworkID : undefined,
        })),
        resolver,
      );
  if (!attachments.complete) return incomplete();
  entries.push(...attachments.entries);

  for (const mount of inspect.Mounts ?? []) {
    if (mount.Type !== "volume") continue;
    if (!mount.Name || !mount.Destination) return incomplete();
    if (!sameRunVolumeNames.has(mount.Name)) return incomplete();
    entries.push({
      type: "MOUNTS",
      targetExternalId: qualifyExternalId(sourceIdentity, `volume:${mount.Name}`),
      destination: mount.Destination,
    });
  }

  return complete(entries);
}

// Swarm services carry only service-spec network attachment evidence. They
// deliberately do not carry engine/node placement, per-task topology, or
// storage mounts in this carrier slice.
export function buildSwarmServiceObservedTopology(
  service: SwarmService,
  resolver: NetworkResolver,
): ObservedTopologyBuild {
  const references = (service.Spec?.Networks ?? []).map((network) => ({
    reference: network.Target,
  }));
  const attachments = attachmentEntries(references, resolver);
  if (!attachments.complete) return incomplete();
  return complete(attachments.entries);
}
