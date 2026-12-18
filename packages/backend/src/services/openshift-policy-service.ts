import { sql, type Kysely, type Transaction } from "kysely";
import { OPENSHIFT_IMPORTER_NAME, typedOpenshiftEndpoint } from "@componode/core";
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

/** OpenShift configurations (Hub-run or Agent-run) that still carry a typed endpoint (derived, not stored). */
export async function countNonCompliantOpenshiftConfigs(executor: Executor = db): Promise<number> {
  const row = await executor
    .selectFrom("importer_configs")
    .select((eb) => eb.fn.countAll<string>().as("n"))
    .where("importerName", "=", OPENSHIFT_IMPORTER_NAME)
    .where(sql`"importer_configs"."scope" ->> 'endpoint'`, "is not", null)
    .where(sql`"importer_configs"."scope" ->> 'endpoint'`, "<>", "")
    .executeTakeFirstOrThrow();
  return Number(row.n);
}

export interface OpenshiftConnection {
  agentId: string | null;
  scope: Record<string, unknown> | null | undefined;
}

/** Normalises a config row (or create input) into the connection the policy inspects. */
export function toOpenshiftConnection(row: { agentId?: string | null; scope?: unknown }): OpenshiftConnection {
  return { agentId: row.agentId ?? null, scope: (row.scope ?? null) as Record<string, unknown> | null };
}

/**
 * Save-time policy check. Applies to every OpenShift config. With the setting
 * on, a typed endpoint is accepted solely when an existing config keeps the
 * same executor kind (Hub vs Agent) and the same endpoint — the connection is
 * unchanged, so label/schedule/pause edits still save; an executor switch is a
 * new connection.
 */
export async function assertOpenshiftTargetPolicy(
  input: { importerName: string; before?: OpenshiftConnection | null; after: OpenshiftConnection },
  executor: Executor = db,
): Promise<void> {
  if (input.importerName !== OPENSHIFT_IMPORTER_NAME) return;
  const endpoint = typedOpenshiftEndpoint(input.after.scope);
  if (endpoint === null) return; // a target (or nothing) is compliant
  if (!(await getRequireOpenshiftTarget(executor))) return;
  const before = input.before;
  const unchanged = Boolean(
    before &&
      Boolean(before.agentId) === Boolean(input.after.agentId) &&
      typedOpenshiftEndpoint(before.scope) === endpoint,
  );
  if (unchanged) return;
  throw Object.assign(
    new Error("This workspace requires a registered OpenShift target; select a target instead of typing the cluster address"),
    { statusCode: 400, code: "TARGET_REQUIRED" },
  );
}
