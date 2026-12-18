import type { FastifyInstance, FastifyReply } from "fastify";
import { createOpenshiftTargetSchema, listOpenshiftTargetsQuerySchema, testOpenshiftTargetSchema, updateOpenshiftTargetSchema } from "@componode/core";
import type { AuthenticatedRequest } from "../plugins/session.js";
import { requireRole } from "../plugins/rbac.js";
import { toActor } from "../services/actor.js";
import { validationFailed } from "./route-helpers.js";
import * as svc from "../services/openshift-target-service.js";

// Spec 104 / ADR-122 Amendment 2 — mirrors /docker-targets for kind OPENSHIFT.
const missing = (reply: FastifyReply) => reply.status(404).send({ code: "TARGET_NOT_FOUND", message: "OpenShift target not found" });
const id = (req: unknown) => (req as { params: { id: string } }).params.id;

export async function openshiftTargetRoutes(app: FastifyInstance) {
  app.get("/openshift-targets", { preHandler: [app.verifySession, requireRole("importer:target:read")] }, async (req, reply) => {
    const p = listOpenshiftTargetsQuerySchema.safeParse(req.query);
    if (!p.success) return validationFailed(reply, p.error.issues);
    return svc.listOpenshiftTargets(p.data);
  });
  app.post("/openshift-targets", { preHandler: [app.verifySession, requireRole("importer:target:create")] }, async (req: AuthenticatedRequest, reply) => {
    const p = createOpenshiftTargetSchema.safeParse(req.body);
    if (!p.success) return validationFailed(reply, p.error.issues);
    return reply.status(201).send({ target: await svc.createOpenshiftTarget(p.data, toActor(req)) });
  });
  app.get("/openshift-targets/:id", { preHandler: [app.verifySession, requireRole("importer:target:read")] }, async (req, reply) => {
    const target = await svc.getOpenshiftTarget(id(req));
    if (!target) return missing(reply);
    return { target, usage: { configCount: await svc.countOpenshiftTargetUsage(target.targetId) } };
  });
  app.patch("/openshift-targets/:id", { preHandler: [app.verifySession, requireRole("importer:target:update")] }, async (req: AuthenticatedRequest, reply) => {
    const p = updateOpenshiftTargetSchema.safeParse(req.body);
    if (!p.success) return validationFailed(reply, p.error.issues);
    const target = await svc.updateOpenshiftTarget(id(req), p.data, toActor(req));
    return target ? { target } : missing(reply);
  });
  app.post("/openshift-targets/:id/enable", { preHandler: [app.verifySession, requireRole("importer:target:update")] }, async (req: AuthenticatedRequest, reply) => {
    const target = await svc.enableOpenshiftTarget(id(req), toActor(req));
    return target ? { target } : missing(reply);
  });
  app.post("/openshift-targets/:id/disable", { preHandler: [app.verifySession, requireRole("importer:target:update")] }, async (req: AuthenticatedRequest, reply) => {
    const target = await svc.disableOpenshiftTarget(id(req), toActor(req));
    return target ? { target } : missing(reply);
  });
  app.post("/openshift-targets/:id/test", { preHandler: [app.verifySession, requireRole("importer:target:test")] }, async (req: AuthenticatedRequest, reply) => {
    const p = testOpenshiftTargetSchema.safeParse(req.body ?? {});
    if (!p.success) return validationFailed(reply, p.error.issues);
    return svc.testOpenshiftTarget(id(req), p.data, toActor(req));
  });
  app.delete("/openshift-targets/:id", { preHandler: [app.verifySession, requireRole("importer:target:delete")] }, async (req: AuthenticatedRequest, reply) => {
    const target = await svc.deleteOpenshiftTarget(id(req), toActor(req));
    return target ? reply.status(204).send() : missing(reply);
  });
}
