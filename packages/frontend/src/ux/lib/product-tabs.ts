import { flags } from "@/ux/lib/flags"

const TABS = ["overview", "map", "components", "packages", "dependencies", "activity"] as const

export type ProductTab = (typeof TABS)[number]

/** Product detail tabs. Shared so the page can read only for the open one (spec 119). */
export const PRODUCT_TABS: readonly ProductTab[] = flags.productPackageRollup
  ? TABS
  : TABS.filter((t) => t !== "packages")
