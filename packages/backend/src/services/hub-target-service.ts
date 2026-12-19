import { uuidv7 } from "uuidv7";
import { z } from "zod";
import type { Actor } from "./audit-service.js";
import { writeEntityChange } from "./audit-service.js";
import { db } from "../db/connection.js";
import type { DB, HubTargetRow } from "../db/types.js";
import { sql, type Kysely, type Transaction } from "kysely";
import { getImporter, getManifest } from "./importer-registry.js";
import { decryptSecrets, loadKeyring } from "../utils/credential-crypto.js";
import { getHubTargetKindSpec, getHubTargetKindSpecs, type HubTargetKind, type HubTargetKindInfo, type HubTargetKindSpec, type Paginated, type ProbeHubTargetInput } from "@componode/core";
import { paginateQuery, sortTarget, type OrderTarget } from "../utils/pagination.js";

// Spec 104 / ADR-122 Amendment 2 + spec 107 / ADR-139: the kind-generic core of
// the Hub-managed target registry. `hub_targets` holds every kind (renamed from
// `docker_targets` by migration 042); every query is filtered by `kind` so a
// per-kind alias API never sees another kind's rows. Kind metadata comes from
// the core registry (`getHubTargetKindSpec`).

export type Executor = Kysely<DB> | Transaction<DB>;
export type Profile = Record<string, unknown>;

/** The registry entry for `kind`; an unregistered kind is a controlled 400. */
export function kindSpec(kind: HubTargetKind): HubTargetKindSpec {
  const spec = getHubTargetKindSpec(kind);
  if (!spec) throw err(400, "VALIDATION_FAILED", `Unknown target kind "${kind}"`);
  return spec;
}

export interface ListQuery {
  page: number;
  pageSize: number;
  search?: string;
  sort: "name" | "targetId" | "enabled" | "createdAt" | "kind";
  order: "asc" | "desc";
}

/** Sort whitelist — `name` sorts by the display `label` column (spec 069 / B.3). */
const SORT_COLUMNS: Record<ListQuery["sort"], OrderTarget> = {
  name: "hub_targets.label",
  targetId: "hub_targets.targetId",
  enabled: "hub_targets.enabled",
  createdAt: "hub_targets.createdAt",
  kind: "hub_targets.kind",
};

type TestController = { controller: AbortController; reject: (e: Error) => void };
const activeTests = new Map<string, Set<TestController>>();

export const err = (statusCode: number, code: string, message: string) =>
  Object.assign(new Error(message), { statusCode, code });

type RowIn = Omit<HubTargetRow, "createdAt" | "updatedAt" | "kind"> & {
  kind: HubTargetKind;
  createdAt: string;
  updatedAt: string;
};
export const toApi = (r: RowIn) => ({ ...r, profile: r.profile as Profile });
export type TargetApi = ReturnType<typeof toApi>;

export async function validateProfile(kind: HubTargetKind, profile: unknown): Promise<Profile> {
  const m = await getManifest(kindSpec(kind).importerName);
  const schema = m.targetProfileSchema as z.ZodTypeAny | undefined;
  if (!schema) throw err(400, "VALIDATION_FAILED", `${kindSpec(kind).label} target profile schema is unavailable`);
  const parsed = schema.safeParse(profile);
  if (!parsed.success) throw err(400, "VALIDATION_FAILED", `Invalid ${kindSpec(kind).label} target profile`);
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
  const label = kindSpec(kind).label;
  let query = executor
    .selectFrom("hub_targets")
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
  let q = db.selectFrom("hub_targets").selectAll();
  if (kind) q = q.where("hub_targets.kind", "=", kind);
  if (query.search) {
    const term = `%${query.search}%`;
    q = q.where((eb) =>
      eb.or([eb("hub_targets.label", "ilike", term), eb("hub_targets.targetId", "ilike", term)]),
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
          .orderBy("hub_targets.id", query.order),
    },
  );
  return { data: data.map(toApi), pagination };
}

export async function getTarget(kind: HubTargetKind, id: string): Promise<TargetApi | null> {
  const r = await db
    .selectFrom("hub_targets")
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
  const spec = kindSpec(kind);
  const profile = await validateProfile(kind, input.profile);
  // `targetId` is unique across kinds (one selector namespace).
  const dup = await db.selectFrom("hub_targets").select("id").where("targetId", "=", input.targetId).executeTakeFirst();
  if (dup) throw err(409, "CONFLICT", `${spec.label} targetId "${input.targetId}" is already in use`);
  const id = uuidv7();
  const now = new Date().toISOString();
  return db.transaction().execute(async (trx) => {
    const row = await trx
      .insertInto("hub_targets")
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
    await trx.updateTable("hub_targets").set(updates).where("id", "=", id).execute();
    await writeEntityChange({ entityType: kindSpec(kind).entityType, entityId: id, action: "updated", changes: updates, actor }, trx);
  });
  return getTarget(kind, id);
}

export async function setTargetEnabled(kind: HubTargetKind, id: string, enabled: boolean, actor: Actor) {
  const spec = kindSpec(kind);
  const existing = await getTarget(kind, id);
  if (!existing) return null;
  if (existing.enabled === enabled) return existing;
  await db.transaction().execute(async (trx) => {
    await trx
      .updateTable("hub_targets")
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
    .where("importerName", "=", kindSpec(kind).importerName)
    .where(sql`"importer_configs"."scope" ->> 'targetId'`, "=", targetId)
    .executeTakeFirstOrThrow();
  return Number(row.n);
}

export async function deleteTarget(kind: HubTargetKind, id: string, actor: Actor) {
  const spec = kindSpec(kind);
  const existing = await getTarget(kind, id);
  if (!existing) return null;
  await db.transaction().execute(async (trx) => {
    // Lock the row, then count references: a config being saved holds a share
    // lock on it, so the count cannot miss an in-flight reference (SC-007).
    await trx.selectFrom("hub_targets").select("id").where("id", "=", id).forUpdate().executeTakeFirst();
    if ((await countTargetUsage(kind, existing.targetId, trx)) > 0) {
      throw err(409, "TARGET_IN_USE", `${spec.label} target "${existing.targetId}" is referenced by an importer config`);
    }
    await trx.deleteFrom("hub_targets").where("id", "=", id).execute();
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
  const spec = kindSpec(kind);
  const row = await db
    .selectFrom("hub_targets")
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

/**
 * Stateless pre-persistence probe (spec 063, generalised by spec 107): validates
 * a prospective profile and secret material, then runs the importer's probe.
 * Writes no rows and no audit events. Only kinds with the `probe` capability.
 */
export async function probeTarget(input: ProbeHubTargetInput) {
  const spec = kindSpec(input.kind);
  if (!spec.capabilities.probe) throw err(400, "VALIDATION_FAILED", `${spec.label} targets do not support probing`);
  const profile = await validateProfile(input.kind, input.profile);
  const required = profileSecretKeys(profile);
  let secrets: Record<string, string> = input.secrets ?? {};
  if (input.credentialId) {
    const cred = await db.selectFrom("credentials").selectAll().where("id", "=", input.credentialId).executeTakeFirst();
    if (!cred || cred.kind !== "STORED") throw err(404, "CREDENTIAL_NOT_FOUND", "Credential not found");
    if (cred.status === "REVOKED") throw err(409, "CREDENTIAL_REVOKED", "Credential is revoked");
    const keyring = await loadKeyring();
    if (!keyring || !cred.encryptedPayload) throw err(503, "CREDENTIAL_KEY_UNAVAILABLE", "Credential key is unavailable");
    secrets = decryptSecrets(cred.encryptedPayload, keyring);
    const provided = new Set(Object.keys(secrets));
    const missing = required.filter((k) => !provided.has(k));
    if (missing.length) throw err(400, "CREDENTIAL_MISSING_KEY", `Missing required secret key ${missing.map((k) => `"${k}"`).join(", ")}`);
  }
  const importer = await getImporter(spec.importerName);
  if (!importer.testSecrets) return { ok: false, error: `${spec.label} importer does not support connectivity tests` };
  return importer.testSecrets(secrets, {}, profile);
}

/**
 * Generic save-time check for a Hub-run importer config (spec 107, ADR-139;
 * replaces the per-kind Docker/OpenShift assertions). The manifest's
 * `targetKind`/`targetRefKey` say which target is selected; it must exist, be
 * enabled and be of that kind, and the linked STORED credentials must cover the
 * manifest's required secrets plus the profile's `*Key` references. An optional
 * reference that the scope does not carry skips the check.
 */
export async function assertHubTargetConfig(importerName: string, scope: Profile, credentialIds: string[], executor: Executor = db) {
  const manifest = await getManifest(importerName);
  const refKey = manifest.targetRefKey;
  if (!refKey) return;
  const kind = manifest.targetKind ?? "DOCKER";
  const spec = kindSpec(kind);
  const targetId = scope[refKey];
  if (manifest.targetRefOptional === true && (targetId === undefined || targetId === null)) return;
  if (typeof targetId !== "string") {
    throw err(400, "VALIDATION_FAILED", manifest.targetRefOptional === true
      ? `${spec.label} ${refKey} must be a string`
      : `${spec.label} scope requires ${refKey}`);
  }
  const { profile } = await resolveHubTargetProfile(kind, targetId, executor);
  const required = [
    ...(manifest.secrets ?? []).filter((s) => s.required).map((s) => s.key),
    ...profileSecretKeys(profile),
  ];
  await assertCredentialKeys([...new Set(required)], credentialIds, executor);
}

/** Registered kinds with their profile JSON Schema (`GET /hub-targets/kinds`). */
export async function listKinds(): Promise<HubTargetKindInfo[]> {
  const out: HubTargetKindInfo[] = [];
  for (const spec of getHubTargetKindSpecs()) {
    let profileSchema: Record<string, unknown> | null = null;
    try {
      const m = await getManifest(spec.importerName);
      if (m.targetProfileSchema) profileSchema = z.toJSONSchema(m.targetProfileSchema as z.ZodType) as Record<string, unknown>;
    } catch {
      profileSchema = null;
    }
    out.push({
      kind: spec.kind,
      label: spec.label,
      importerName: spec.importerName,
      testRequiresConfig: spec.testRequiresConfig,
      capabilities: spec.capabilities,
      profileSchema,
    });
  }
  return out;
}

/** The kind of the target with this row id, or null when it does not exist (generic by-id routes). */
export async function kindOfTarget(id: string): Promise<HubTargetKind | null> {
  const r = await db.selectFrom("hub_targets").select("kind").where("id", "=", id).executeTakeFirst();
  return r ? r.kind : null;
}
