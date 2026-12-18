import type { Actor } from "./audit-service.js";
import { db } from "../db/connection.js";
import type { CreateDockerTargetInput, ListDockerTargetsQuery, Paginated, ProbeDockerTargetInput, TestDockerTargetInput, UpdateDockerTargetInput } from "@componode/core";
import { getImporter } from "./importer-registry.js";
import { decryptSecrets, loadKeyring } from "../utils/credential-crypto.js";
import * as hub from "./hub-target-service.js";
import { err, profileSecretKeys, validateProfile, type Executor, type Profile, type TargetApi } from "./hub-target-service.js";
import type { HubTargetKind } from "@componode/core";

// Docker facade over the kind-parameterised Hub target registry (ADR-122;
// spec 104 / ADR-122 Amendment 2 moved the shared mechanics into
// hub-target-service.ts). Export names and behavior are unchanged for Docker.
export { profileSecretKeys };

const DOCKER = "DOCKER" as const;

/**
 * Resolves an enabled Hub target. `kind` defaults to Docker; the OpenShift
 * run/test paths pass `"OPENSHIFT"` (spec 104). Callers keep importing it from
 * this module so existing mocks keep working.
 */
export async function resolveHubTargetProfile(targetId: string, executor: Executor = db, kind: HubTargetKind = DOCKER) {
  return hub.resolveHubTargetProfile(kind, targetId, executor);
}

export async function assertHubDockerConfig(scope: Profile, credentialIds: string[], executor: Executor = db) {
  const targetId = scope.targetId;
  if (typeof targetId !== "string") throw err(400, "VALIDATION_FAILED", "Docker scope requires targetId");
  const { profile } = await resolveHubTargetProfile(targetId, executor, DOCKER);
  await hub.assertCredentialKeys(profileSecretKeys(profile), credentialIds, executor);
}

// Spec 068 / ADR-130: standardized list contract — see hub-target-service.
export function listDockerTargets(query: ListDockerTargetsQuery): Promise<Paginated<TargetApi>> {
  return hub.listTargets(DOCKER, query);
}
export const getDockerTarget = (id: string) => hub.getTarget(DOCKER, id);
export const createDockerTarget = (input: CreateDockerTargetInput, actor: Actor) => hub.createTarget(DOCKER, input, actor);
export const updateDockerTarget = (id: string, input: UpdateDockerTargetInput, actor: Actor) => hub.updateTarget(DOCKER, id, input, actor);
export const enableDockerTarget = (id: string, a: Actor) => hub.setTargetEnabled(DOCKER, id, true, a);
export const disableDockerTarget = (id: string, a: Actor) => hub.setTargetEnabled(DOCKER, id, false, a);
export const deleteDockerTarget = (id: string, actor: Actor) => hub.deleteTarget(DOCKER, id, actor);
export const testDockerTarget = (id: string, input: TestDockerTargetInput, actor: Actor) => hub.testTarget(DOCKER, id, input, actor);

/**
 * Stateless pre-persistence probe (spec 063): validates a prospective profile
 * and secret material, then runs the importer's /version probe. Writes no
 * rows and no audit events — the caller may discard the result freely.
 */
export async function probeDockerTarget(input: ProbeDockerTargetInput) {
  const profile = await validateProfile(DOCKER, input.profile);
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
  const importer = await getImporter("docker");
  if (!importer.testSecrets) return { ok: false, error: "Docker importer does not support connectivity tests" };
  return importer.testSecrets(secrets, {}, profile);
}
