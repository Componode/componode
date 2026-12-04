import type { ObservedTopologyRelation } from "../constants/observed-topology.js";
import type { Paginated } from "../schemas/list-params.js";

export interface ObservedTopologyComponentRef {
  id: string;
  name: string;
  slug: string;
  category: string;
  provider: string;
  resourceType: string;
  lifecycle: string;
}

export interface ObservedTopologyInstanceRef {
  id: string;
  componentId: string;
  slug: string;
  externalId: string;
  environment: string;
  effectiveEnvironment: string;
  status: string;
}

export interface ObservedTopologyProvenance {
  sourceId: string;
  sourceLabel: string | null;
  importerName: string;
  externalIdentity: string;
  configId: string | null;
  importRunId: string | null;
  createdAt: string;
  lastObservedAt: string;
}

export interface ObservedTopologyClaimItem {
  relation: ObservedTopologyRelation;
  subjectInstance: ObservedTopologyInstanceRef;
  subjectComponent: ObservedTopologyComponentRef;
  targetComponent: ObservedTopologyComponentRef;
  destination: string | null;
  provenance: ObservedTopologyProvenance[];
}

export interface ObservedTopologyReadResult {
  component: ObservedTopologyComponentRef;
  direction: "forward" | "reverse";
  data: Paginated<ObservedTopologyClaimItem>["data"];
  pagination: Paginated<ObservedTopologyClaimItem>["pagination"];
  visibility: {
    hiddenClaimCount: number;
  };
}
