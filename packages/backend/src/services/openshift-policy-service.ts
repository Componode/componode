import { sql, type Kysely, type Transaction } from "kysely";
import { db } from "../db/connection.js";
import type { DB } from "../db/types.js";

// Spec 105 / ADR-138 Amendment 10 — workspace policy that makes Hub-managed
// OpenShift targets mandatory for Hub-run OpenShift configurations. Kept free
// of other service imports so settings-service and the config service can both
// depend on it without a cycle.

type Executor = Kysely<DB> | Transaction<DB>;

export const REQUIRE_OPENSHIFT_TARGET_KEY = "requireOpenshiftTarget";

/** Reads the committed setting from `executor` (default false); never the process cache. */
export async function getRequireOpenshiftTarget(executor: Executor = db): Promise<boolean> {
  const row = await executor
    .selectFrom("app_settings")
    .select("value")
    .where("key", "=", REQUIRE_OPENSHIFT_TARGET_KEY)
    .executeTakeFirst();
  return row?.value === true;
}

/** Hub-run OpenShift configurations that still carry a typed endpoint (derived, not stored). */
export async function countNonCompliantOpenshiftConfigs(executor: Executor = db): Promise<number> {
  const row = await executor
    .selectFrom("importer_configs")
    .select((eb) => eb.fn.countAll<string>().as("n"))
    .where("importerName", "=", "openshift")
    .where("agentId", "is", null)
    .where(sql`"importer_configs"."scope" ->> 'endpoint'`, "is not", null)
    .where(sql`"importer_configs"."scope" ->> 'endpoint'`, "<>", "")
    .executeTakeFirstOrThrow();
  return Number(row.n);
}

export interface OpenshiftConnection {
  agentId: string | null;
  scope: Record<string, unknown> | null | undefined;
}

/**
 * Save-time policy check (contracts/importer-config-enforcement.md). Applies
 * to Hub-run OpenShift configs only. With the setting on, a typed endpoint is
 * accepted solely when an existing Hub-run config keeps the same endpoint
 * (the connection is unchanged, so label/schedule/pause edits still save).
 */
export async function assertOpenshiftTargetPolicy(
  input: { importerName: string; before?: OpenshiftConnection | null; after: OpenshiftConnection },
  executor: Executor = db,
): Promise<void> {
  if (input.importerName !== "openshift" || input.after.agentId) return;
  const endpoint = input.after.scope?.endpoint;
  if (typeof endpoint !== "string" || endpoint === "") return; // a target (or nothing) is compliant
  if (!(await getRequireOpenshiftTarget(executor))) return;
  const before = input.before;
  const unchanged = Boolean(before && !before.agentId && before.scope?.endpoint === endpoint);
  if (unchanged) return;
  throw Object.assign(
    new Error("This workspace requires a registered Hub-managed OpenShift target; select a target instead of typing the cluster address"),
    { statusCode: 400, code: "TARGET_REQUIRED" },
  );
}
