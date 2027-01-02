import type { InstanceStatus } from "../constants/instance-status.js";
import type { ProductType } from "../constants/product-types.js";
import type { SourceFreshnessState } from "../constants/source-freshness.js";
import type { CatalogCoverage } from "./catalog-coverage.js";

/** Dashboard inventory totals (spec 119, FR-003 populations). */
export interface DashboardInventory {
  products: { total: number; byType: Record<ProductType, number> };
  components: { total: number; libraries: number };
  instances: {
    total: number;
    byStatus: Record<Exclude<InstanceStatus, "GONE">, number>;
    gone: number;
  };
  /** Created in the trailing 7 days, same populations as the totals. */
  deltas: { products: number; components: number; instances: number };
  activeImporters: number;
  lastImportAt: string | null;
}

/** Dashboard catalog gaps (spec 119). */
export interface DashboardGaps {
  coverage: CatalogCoverage;
  freshness: {
    sources: Record<SourceFreshnessState, number>;
    neverImportedConfigs: number;
  };
}
