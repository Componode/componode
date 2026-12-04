import type { DepSource } from "./digital-product.js";
import type { ObservedTopologyComponentRef } from "./observed-topology.js";

/** Product identity for the supporting-infrastructure aggregate read. */
export interface ProductSupportingInfrastructureProductRef {
  id: string;
  name: string;
  slug: string;
}

/** Product-scope coverage totals for visible observed supporting infrastructure. */
export interface ProductSupportingInfrastructureScopeSummary {
  reachableComponentCount: number;
  componentsWithVisibleSupport: number;
  componentsWithoutVisibleSupport: number;
  hiddenClaimCount: number;
}

/** Compact per-component aggregate keyed to the Product Components tab rows. */
export interface ProductSupportingInfrastructureComponentSummary {
  component: ObservedTopologyComponentRef;
  depSources: DepSource[];
  visibleTargetCount: number;
  hiddenClaimCount: number;
}

/** `GET /products/:slug/supporting-infrastructure/summary` response. */
export interface ProductSupportingInfrastructureSummary {
  product: ProductSupportingInfrastructureProductRef;
  includeGone: boolean;
  scope: ProductSupportingInfrastructureScopeSummary;
  components: ProductSupportingInfrastructureComponentSummary[];
}
