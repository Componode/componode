import type { Actor } from "./audit-service.js";
import { db } from "../db/connection.js";
import type {
  CreateOpenshiftTargetInput,
  ListOpenshiftTargetsQuery,
  TestOpenshiftTargetInput,
  UpdateOpenshiftTargetInput,
} from "@componode/core";
import * as hub from "./hub-target-service.js";
import { err, type Executor, type Profile } from "./hub-target-service.js";

// OpenShift facade over the kind-parameterised Hub target registry (spec 104,
// ADR-122 Amendment 2). The profile is only `{ endpoint }`; the ServiceAccount
// token and optional CA certificate stay credentials on the importer config.
const OPENSHIFT = "OPENSHIFT" as const;

export const listOpenshiftTargets = (query: ListOpenshiftTargetsQuery) => hub.listTargets(OPENSHIFT, query);
export const getOpenshiftTarget = (id: string) => hub.getTarget(OPENSHIFT, id);
export const createOpenshiftTarget = (input: CreateOpenshiftTargetInput, actor: Actor) => hub.createTarget(OPENSHIFT, input, actor);
export const updateOpenshiftTarget = (id: string, input: UpdateOpenshiftTargetInput, actor: Actor) => hub.updateTarget(OPENSHIFT, id, input, actor);
export const enableOpenshiftTarget = (id: string, a: Actor) => hub.setTargetEnabled(OPENSHIFT, id, true, a);
export const disableOpenshiftTarget = (id: string, a: Actor) => hub.setTargetEnabled(OPENSHIFT, id, false, a);
export const deleteOpenshiftTarget = (id: string, a: Actor) => hub.deleteTarget(OPENSHIFT, id, a);
export const testOpenshiftTarget = (id: string, input: TestOpenshiftTargetInput, a: Actor) => hub.testTarget(OPENSHIFT, id, input, a);
export const countOpenshiftTargetUsage = (targetId: string) => hub.countTargetUsage(OPENSHIFT, targetId);

/**
 * Save-time check for a Hub OpenShift config (executor = Hub): the selected
 * target exists, is enabled and is of kind OPENSHIFT, and the linked STORED
 * credentials cover the ServiceAccount `token`. A config that carries its own
 * `endpoint` has no `targetId` and skips this entirely.
 */
export async function assertHubOpenshiftConfig(scope: Profile, credentialIds: string[], executor: Executor = db) {
  const targetId = scope.targetId;
  if (targetId === undefined || targetId === null) return;
  if (typeof targetId !== "string") throw err(400, "VALIDATION_FAILED", "OpenShift targetId must be a string");
  await hub.resolveHubTargetProfile(OPENSHIFT, targetId, executor);
  await hub.assertCredentialKeys(["token"], credentialIds, executor);
}
