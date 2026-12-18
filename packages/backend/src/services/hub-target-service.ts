import { uuidv7 } from "uuidv7";
import { z } from "zod";
import type { Actor } from "./audit-service.js";
import { writeEntityChange } from "./audit-service.js";
import { db } from "../db/connection.js";
import type { DB, DockerTargetRow } from "../db/types.js";
import { sql, type Kysely, type Transaction } from "kysely";
import { getImporter, getManifest } from "./importer-registry.js";
import { decryptSecrets, loadKeyring } from "../utils/credential-crypto.js";
import type { HubTargetKind, Paginated } from "@componode/core";
import { paginateQuery, sortTarget, type OrderTarget } from "../utils/pagination.js";

// Spec 104 / ADR-122 Amendment 2: the kind-parameterised core of the
// Hub-managed target registry. `docker_targets` (historical name) holds both
// kinds; every query is filtered by `kind` so a Docker API never sees an
// OpenShift row and vice versa. `docker-target-service.ts` and
// `openshift-target-service.ts` are thin per-kind facades over this module.

export type Executor = Kysely<DB> | Transaction<DB>;
export type Profile = Record<string, unknown>;

interface KindSpec {
  label: string;
  importerName: string;
  entityType: string;
  /** The test needs a Hub config that selects the target (it supplies the credentials). */
  testRequiresConfig: boolean;
}

export const KINDS: Record<HubTargetKind, KindSpec> = {
  DOCKER: { label: "Docker", importerName: "docker", entityType: "docker_target", testRequiresConfig: false },
  OPENSHIFT: { label: "OpenShift", importerName: "openshift", entityType: "openshift_target", testRequiresConfig: true },
};

export interface ListQuery {
  page: number;
  pageSize: number;
  search?: string;
  sort: "name" | "targetId" | "enabled" | "createdAt" | "kind";
  order: "asc" | "desc";
}

/** Sort whitelist — `name` sorts by the display `label` column (spec 069 / B.3). */
const SORT_COLUMNS: Record<ListQuery["sort"], OrderTarget> = {
  name: "docker_targets.label",
  targetId: "docker_targets.targetId",
  enabled: "docker_targets.enabled",
  createdAt: "docker_targets.createdAt",
  kind: "docker_targets.kind",
};

type TestController = { controller: AbortController; reject: (e: Error) => void };
const activeTests = new Map<string, Set<TestController>>();

export const err = (statusCode: number, code: string, message: string) =>
  Object.assign(new Error(message), { statusCode, code });

type RowIn = Omit<DockerTargetRow, "createdAt" | "updatedAt" | "kind"> & {
  kind: HubTargetKind;
  createdAt: string;
  updatedAt: string;
};
export const toApi = (r: RowIn) => ({ ...r, profile: r.profile as Profile });
export type TargetApi = ReturnType<typeof toApi>;

export async function validateProfile(kind: HubTargetKind, profile: unknown): Promise<Profile> {
  const m = await getManifest(KINDS[kind].importerName);
  const schema = m.targetProfileSchema as z.ZodTypeAny | undefined;
  if (!schema) throw err(400, "VALIDATION_FAILED", `${KINDS[kind].label} target profile schema is unavailable`);
  const parsed = schema.safeParse(profile);
  if (!parsed.success) throw err(400, "VALIDATION_FAILED", `Invalid ${KINDS[kind].label} target profile`);
  return parsed.data as Profile;
}

export function profileSecretKeys(profile: Profile): string[] {
  return Object.entries(profile)
    .filter(([k, v]) => k.endsWith("Key") && typeof v === "string" && v.length > 0)
    .map(([, v]) => v as string);
}

/** Resolves an enabled target of `kind` by selector; other kinds read as not found. */
export async function resolveHubTargetProfile(
  kind: HubTargetKind,
  targetId: string,
  executor: Executor = db,
) {
  const label = KINDS[kind].label;
  let query = executor
    .selectFrom("docker_targets")
    .selectAll()
    .where("targetId", "=", targetId)
    .where("kind", "=", kind);
  // Inside a save transaction, share-lock the target so a concurrent delete
  // waits for the saving config and then sees it as a reference (SC-007).
  if (executor !== db) query = query.forShare();
  const row = await query.executeTakeFirst();
  if (!row) throw err(404, "TARGET_NOT_FOUND", `${label} target not found: ${targetId}`);
  if (!row.enabled) throw err(409, "TARGET_DISABLED", `${label} target "${row.label}" is disabled`);
  try {
    return { target: toApi(row), profile: await validateProfile(kind, row.profile) };
  } catch {
    throw err(400, "TARGET_RESOLUTION_FAILED", `${label} target "${targetId}" profile is malformed`);
  }
}

/** Lists one kind, or every kind when `kind` is omitted (combined view, spec 104 FR-006). */
export async function listTargets(kind: HubTargetKind | undefined, query: ListQuery): Promise<Paginated<TargetApi>> {
  let q = db.selectFrom("docker_targets").selectAll();
  if (kind) q = q.where("docker_targets.kind", "=", kind);
  if (query.search) {
    const term = `%${query.search}%`;
    q = q.where((eb) =>
      eb.or([eb("docker_targets.label", "ilike", term), eb("docker_targets.targetId", "ilike", term)]),
    );
  }
  const { data, pagination } = await paginateQuery(
    q,
    { page: query.page, pageSize: query.pageSize },
    {
      orderBy: (qb) =>
        // Deterministic tie-break (ADR-130).
        qb
          .orderBy(sortTarget(SORT_COLUMNS, query.sort, SORT_COLUMNS.name), query.order)
          .orderBy("docker_targets.id", query.order),
    },
  );
  return { data: data.map(toApi), pagination };
}

export async function getTarget(kind: HubTargetKind, id: string): Promise<TargetApi | null> {
  const r = await db
    .selectFrom("docker_targets")
    .selectAll()
    .where("id", "=", id)
    .where("kind", "=", kind)
    .executeTakeFirst();
  return r ? toApi(r) : null;
}

export async function createTarget(
  kind: HubTargetKind,
  input: { targetId: string; label: string; description?: string; profile: unknown },
  actor: Actor,
) {
  const spec = KINDS[kind];
  const profile = await validateProfile(kind, input.profile);
  // `targetId` is unique across kinds (one selector namespace).
  const dup = await db.selectFrom("docker_targets").select("id").where("targetId", "=", input.targetId).executeTakeFirst();
  if (dup) throw err(409, "CONFLICT", `${spec.label} targetId "${input.targetId}" is already in use`);
  const id = uuidv7();
  const now = new Date().toISOString();
  return db.transaction().execute(async (trx) => {
    const row = await trx
      .insertInto("docker_targets")
      .values({
        id,
        kind,
        targetId: input.targetId,
        label: input.label,
        description: input.description ?? null,
        profile,
        enabled: true,
        createdBy: actor.id,
        createdAt: now,
        updatedAt: now,
      })
      .returningAll()
      .executeTakeFirstOrThrow();
    await writeEntityChange(
      { entityType: spec.entityType, entityId: id, action: "created", changes: { targetId: input.targetId, label: input.label, profile }, actor },
      trx,
    );
    return toApi(row);
  });
}

export async function updateTarget(
  kind: HubTargetKind,
  id: string,
  input: { label?: string; description?: string | null },
  actor: Actor,
) {
  const existing = await getTarget(kind, id);
  if (!existing) return null;
  if (input.label === undefined && input.description === undefined) return existing;
  const updates = {
    ...(input.label !== undefined ? { label: input.label } : {}),
    ...(input.description !== undefined ? { description: input.description } : {}),
    updatedBy: actor.id,
    updatedAt: new Date().toISOString(),
  };
  await db.transaction().execute(async (trx) => {
    await trx.updateTable("docker_targets").set(updates).where("id", "=", id).execute();
    await writeEntityChange({ entityType: KINDS[kind].entityType, entityId: id, action: "updated", changes: updates, actor }, trx);
  });
  return getTarget(kind, id);
}

export async function setTargetEnabled(kind: HubTargetKind, id: string, enabled: boolean, actor: Actor) {
  const spec = KINDS[kind];
  const existing = await getTarget(kind, id);
  if (!existing) return null;
  if (existing.enabled === enabled) return existing;
  await db.transaction().execute(async (trx) => {
    await trx
      .updateTable("docker_targets")
      .set({ enabled, updatedBy: actor.id, updatedAt: new Date().toISOString() })
      .where("id", "=", id)
      .execute();
    await writeEntityChange(
      {
        entityType: spec.entityType,
        entityId: id,
        action: enabled ? "enabled" : "disabled",
        changes: { targetId: existing.targetId, label: existing.label, profile: existing.profile },
        actor,
      },
      trx,
    );
  });
  if (!enabled) {
    for (const c of activeTests.get(existing.targetId) ?? []) c.controller.abort();
    const runs = await db
      .selectFrom("import_runs")
      .innerJoin("importer_configs", "importer_configs.id", "import_runs.configId")
      .select("import_runs.id")
      .where("importer_configs.importerName", "=", spec.importerName)
      .where("import_runs.agentId", "is", null)
      .where("import_runs.status", "in", ["PENDING", "RUNNING"])
      .where(sql`"importer_configs"."scope" ->> 'targetId'`, "=", existing.targetId)
      .execute();
    const { cancelRun } = await import("./import-run-service.js");
    await Promise.all(runs.map((r) => cancelRun(r.id, "TARGET_DISABLED")));
  }
  return getTarget(kind, id);
}

/** Number of importer configurations that select this target. */
export async function countTargetUsage(kind: HubTargetKind, targetId: string, executor: Executor = db): Promise<number> {
  const row = await executor
    .selectFrom("importer_configs")
    .select((eb) => eb.fn.countAll<string>().as("n"))
    .where("importerName", "=", KINDS[kind].importerName)
    .where(sql`"importer_configs"."scope" ->> 'targetId'`, "=", targetId)
    .executeTakeFirstOrThrow();
  return Number(row.n);
}

export async function deleteTarget(kind: HubTargetKind, id: string, actor: Actor) {
  const spec = KINDS[kind];
  const existing = await getTarget(kind, id);
  if (!existing) return null;
  await db.transaction().execute(async (trx) => {
    // Lock the row, then count references: a config being saved holds a share
    // lock on it, so the count cannot miss an in-flight reference (SC-007).
    await trx.selectFrom("docker_targets").select("id").where("id", "=", id).forUpdate().executeTakeFirst();
    if ((await countTargetUsage(kind, existing.targetId, trx)) > 0) {
      throw err(409, "TARGET_IN_USE", `${spec.label} target "${existing.targetId}" is referenced by an importer config`);
    }
    await trx.deleteFrom("docker_targets").where("id", "=", id).execute();
    await writeEntityChange(
      {
        entityType: spec.entityType,
        entityId: id,
        action: "deleted",
        changes: { targetId: existing.targetId, label: existing.label, profile: existing.profile },
        actor,
      },
      trx,
    );
  });
  return existing;
}

export async function testTarget(kind: HubTargetKind, id: string, input: { configId?: string }, actor: Actor) {
  const spec = KINDS[kind];
  const row = await db
    .selectFrom("docker_targets")
    .selectAll()
    .where("id", "=", id)
    .where("kind", "=", kind)
    .executeTakeFirst();
  if (!row) throw err(404, "TARGET_NOT_FOUND", `${spec.label} target not found`);
  const finish = async (ok: boolean, error?: string, message?: string) => {
    await writeEntityChange(
      { entityType: spec.entityType, entityId: id, action: "tested", changes: { targetId: row.targetId, label: row.label, ok, ...(error ? { error } : {}) }, actor },
    );
    return { ok, ...(error ? { error } : {}), ...(message ? { message } : {}) };
  };
  if (!row.enabled) return finish(false, "TARGET_DISABLED");
  const profile = await validateProfile(kind, row.profile);
  const keys = profileSecretKeys(profile);
  // Some kinds always need a config: the OpenShift ServiceAccount token is a config credential.
  const needsConfig = spec.testRequiresConfig || keys.length > 0;
  const configHint = `Pick a Hub importer configuration that selects this ${spec.label} target — it supplies the credentials for the test.`;
  let scope: Profile = { targetId: row.targetId };
  let credentialIds: string[] = [];
  if (needsConfig) {
    if (!input.configId) return finish(false, spec.testRequiresConfig ? "TARGET_RESOLUTION_FAILED" : "CREDENTIAL_MISSING_KEY", configHint);
    const cfg = await db.selectFrom("importer_configs").selectAll().where("id", "=", input.configId).executeTakeFirst();
    if (!cfg || cfg.importerName !== spec.importerName || cfg.agentId !== null || cfg.scope?.targetId !== row.targetId) {
      return finish(false, "TARGET_RESOLUTION_FAILED", configHint);
    }
    scope = cfg.scope;
    credentialIds = (await db.selectFrom("importer_config_credentials").select("credentialId").where("configId", "=", cfg.id).execute()).map((r) => r.credentialId);
  }
  const keyring = await loadKeyring();
  const secrets: Record<string, string> = {};
  if (credentialIds.length) {
    if (!keyring) return finish(false, "CREDENTIAL_KEY_UNAVAILABLE");
    const creds = await db.selectFrom("credentials").selectAll().where("id", "in", credentialIds).where("kind", "=", "STORED").execute();
    for (const c of creds) Object.assign(secrets, decryptSecrets(c.encryptedPayload!, keyring));
  }
  const ctl: TestController = { controller: new AbortController(), reject: () => undefined };
  const abort = new Promise<never>((_, reject) => {
    ctl.reject = reject;
    ctl.controller.signal.addEventListener("abort", () => reject(err(409, "TARGET_DISABLED", "Target was disabled")));
  });
  const set = activeTests.get(row.targetId) ?? new Set<TestController>();
  set.add(ctl);
  activeTests.set(row.targetId, set);
  try {
    const importer = await getImporter(spec.importerName);
    const result = await Promise.race([importer.testSecrets!(secrets, scope, profile), abort]);
    return await finish(result.ok, result.error);
  } catch (e) {
    return await finish(false, (e as { code?: string }).code ?? "TARGET_RESOLUTION_FAILED");
  } finally {
    set.delete(ctl);
  }
}

/** Save-time check shared by per-kind config assertions: stored credentials cover `required` keys. */
export async function assertCredentialKeys(required: string[], credentialIds: string[], executor: Executor = db) {
  if (!required.length) return;
  const creds = credentialIds.length
    ? await executor.selectFrom("credentials").select(["keyHints"]).where("id", "in", credentialIds).where("kind", "=", "STORED").execute()
    : [];
  const provided = new Set(creds.flatMap((c) => Object.keys(c.keyHints ?? {})));
  const missing = required.filter((k) => !provided.has(k));
  if (missing.length) {
    throw err(400, "CREDENTIAL_MISSING_KEY", `Missing required secret key ${missing.map((k) => `"${k}"`).join(", ")}`);
  }
}
