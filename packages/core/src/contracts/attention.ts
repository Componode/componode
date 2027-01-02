import type { AttentionKind } from "../constants/attention.js";
import type { Paginated } from "../schemas/list-params.js";

/** One affected item in the attention worklist (spec 119). Derived on read. */
export interface AttentionItem {
  /** `<itemType>:<id>` — one item per key. */
  key: string;
  /** Highest-ranked of `kinds`; `detail`, `at`, `href` and `failureCount` describe it. */
  kind: AttentionKind;
  kinds: AttentionKind[];
  label: string;
  detail: string | null;
  href: string;
  at: string | null;
  failureCount: number | null;
  /** Owning Team, else Line of Business. */
  owner: { type: "TEAM" | "LOB"; name: string } | null;
  /** Component items only: dependent non-retired products (first 3 by name). */
  affectedProducts: {
    total: number;
    items: { name: string; slug: string }[];
  } | null;
}

export interface AttentionList extends Paginated<AttentionItem> {
  /** Failing importers, stale sources and offline agents over all visible items. */
  importerIssues: number;
}
