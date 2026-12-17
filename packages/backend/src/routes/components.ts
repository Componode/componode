import type { FastifyInstance, FastifyRequest, FastifyReply } from "fastify";
import { z } from "zod";
import { listComponentsQuerySchema, updateComponentSchema, createComponentSchema, createInstanceBlockSchema, componentRelationshipsQuerySchema, observedTopologyQuerySchema, listBomQuerySchema, bomSummaryQuerySchema, bomExportQuerySchema, EDGE_KINDS } from "@componode/core";
import type { AuthenticatedRequest } from "../plugins/session.js";
import { requireRole } from "../plugins/rbac.js";
import { listComponents, getComponentById } from "../services/component-catalog-service.js";
import { getComponentRelationships } from "../services/component-relationship-service.js";
import { getObservedTopology } from "../services/observed-topology-service.js";
import { updateComponent, createComponent } from "../services/component-group-service.js";
import { createComponentInstance } from "../services/component-instance-service.js";
import { toActor } from "../services/actor.js";
import { acknowledgeCertificate } from "../services/certificate-service.js";
import {
  listPlatformCandidates,
  listComponentDependents,
  promoteComponentToPlatform,
} from "../services/platform-promotion-service.js";
import { sendServiceError, validationFailed } from "./route-helpers.js";
import { getBomForComponent, getBomSummary } from "../services/bom-service.js";
import { exportBom } from "../services/bom-export.js";
import { suppressComponentEdge } from "../services/component-edge-store.js";

const componentIdParam = z.object({ id: z.string().uuid() });
// ADR-137: acknowledge takes no input; reject unknown fields (ADR-095).
const acknowledgeCertificateBody = z.object({}).strict();

// Spec 076 / UX-EDGE-02 — Hide edge request body (strict, ADR-095).
const suppressEdgeSchema = z
  .object({
    edgeKind: z.enum(EDGE_KINDS),
    fromComponentId: z.string().uuid(),
    toComponentId: z.string().uuid(),
  })
  .strict();

export async function componentRoutes(app: FastifyInstance): Promise<void> {
  // Static route — find-my-way resolves it ahead of /components/:id.
  app.get("/components/platform-candidates", {
    preHandler: [app.verifySession],
  }, async (_req: FastifyRequest, reply: FastifyReply) => {
    const candidates = await listPlatformCandidates();
    return reply.status(200).send({ candidates });
  });

  app.get("/components/:id/dependents", {
    preHandler: [app.verifySession],
  }, async (req: FastifyRequest, reply: FastifyReply) => {
    const params = componentIdParam.safeParse(req.params);
    if (!params.success) return validationFailed(reply, params.error.issues);
    const { id } = params.data;
    const component = await getComponentById(id);
    if (!component) {
      return reply.status(404).send({ code: "NOT_FOUND", message: "Component not found" });
    }
    return reply.status(200).send({ dependents: await listComponentDependents(id) });
  });

  // Spec 091 / ADR-136: dedicated read-only observed-topology view. It is
  // intentionally separate from the ADR-128 typed relationship payload.
  app.get("/components/:id/observed-topology", {
    preHandler: [app.verifySession],
  }, async (req: FastifyRequest, reply: FastifyReply) => {
    const params = componentIdParam.safeParse(req.params);
    if (!params.success) return validationFailed(reply, params.error.issues);
    const query = observedTopologyQuerySchema.safeParse(req.query);
    if (!query.success) {
      return validationFailed(reply, query.error.issues);
    }
    const result = await getObservedTopology(params.data.id, query.data);
    if (!result) {
      return reply.status(404).send({ code: "NOT_FOUND", message: "Component not found" });
    }
    return reply.status(200).send(result);
  });

  // Spec 060 / ADR-128: read-only one-hop relationship view — authenticated,
  // side-effect-free (ADR-094), no role gate beyond session.
  app.get("/components/:id/relationships", {
    preHandler: [app.verifySession],
  }, async (req: FastifyRequest, reply: FastifyReply) => {
    const params = componentIdParam.safeParse(req.params);
    if (!params.success) return validationFailed(reply, params.error.issues);
    const query = componentRelationshipsQuerySchema.safeParse(req.query);
    if (!query.success) {
      return validationFailed(reply, query.error.issues);
    }
    const result = await getComponentRelationships(params.data.id, {
      includeGone: query.data.includeGone,
    });
    if (!result) {
      return reply.status(404).send({ code: "NOT_FOUND", message: "Component not found" });
    }
    return reply.status(200).send(result);
  });

  // Spec 073 / ADR-131: read-only BOM surfaces — session-gated, strict Zod
  // (ADR-094/095/097). Register order is irrelevant: find-my-way keys on
  // the static `bom`/`summary` segments ahead of `/components/:id`.
  app.get("/components/:id/bom/summary", {
    preHandler: [app.verifySession],
  }, async (req: FastifyRequest, reply: FastifyReply) => {
    const params = componentIdParam.safeParse(req.params);
    if (!params.success) return validationFailed(reply, params.error.issues);
    const query = bomSummaryQuerySchema.safeParse(req.query);
    if (!query.success) return validationFailed(reply, query.error.issues);
    const component = await getComponentById(params.data.id);
    if (!component) {
      return reply.status(404).send({ code: "NOT_FOUND", message: "Component not found" });
    }
    return reply
      .status(200)
      .send(await getBomSummary(params.data.id, query.data.instanceId));
  });

  // Spec 073 US4 — streamed export, always the full BOM for the selected
  // component/instance (list filters never apply, Q3). Registered with
  // the static `bom`/`summary`/`export` segments ahead of `/components/:id`.
  app.get("/components/:id/bom/export", {
    preHandler: [app.verifySession],
  }, async (req: FastifyRequest, reply: FastifyReply) => {
    const params = componentIdParam.safeParse(req.params);
    if (!params.success) return validationFailed(reply, params.error.issues);
    const query = bomExportQuerySchema.safeParse(req.query);
    if (!query.success) return validationFailed(reply, query.error.issues);
    const result = await exportBom(
      params.data.id,
      query.data.format,
      query.data.instanceId,
    );
    if (!result) {
      return reply.status(404).send({ code: "NOT_FOUND", message: "Component or instance not found" });
    }
    return reply
      .header("Content-Disposition", `attachment; filename="${result.filename}"`)
      .type(result.contentType)
      .send(result.stream);
  });

  app.get("/components/:id/bom", {
    preHandler: [app.verifySession],
  }, async (req: FastifyRequest, reply: FastifyReply) => {
    const params = componentIdParam.safeParse(req.params);
    if (!params.success) return validationFailed(reply, params.error.issues);
    const query = listBomQuerySchema.safeParse(req.query);
    if (!query.success) return validationFailed(reply, query.error.issues);
    const component = await getComponentById(params.data.id);
    if (!component) {
      return reply.status(404).send({ code: "NOT_FOUND", message: "Component not found" });
    }
    return reply
      .status(200)
      .send(await getBomForComponent(params.data.id, query.data));
  });

  // Manual first-instance recovery (spec 054): intentionally scoped to the
  // zero-instance path — checks then use the regular URL Check editor.
  app.post("/components/:id/instances", {
    preHandler: [app.verifySession, requireRole("component:update")],
  }, async (req: AuthenticatedRequest, reply: FastifyReply) => {
    const params = componentIdParam.safeParse(req.params);
    if (!params.success) return validationFailed(reply, params.error.issues);
    const parsed = createInstanceBlockSchema.safeParse(req.body);
    if (!parsed.success) {
      return validationFailed(reply, parsed.error.issues);
    }
    try {
      const instance = await createComponentInstance(
        params.data.id,
        parsed.data,
        toActor(req),
      );
      return reply.status(201).send({ instance });
    } catch (err) {
      return sendServiceError(reply, err);
    }
  });

  // Manual component creation (spec 042, gap G29).
  app.post("/components", {
    preHandler: [app.verifySession, requireRole("component:create")],
  }, async (req: AuthenticatedRequest, reply: FastifyReply) => {
    const parsed = createComponentSchema.safeParse(req.body);
    if (!parsed.success) {
      return validationFailed(reply, parsed.error.issues);
    }
    // Spec 058 (ADR-126): the manual monitoring block is retired — managed
    // checks are authored through ImporterConfig; ordinary Component and
    // Instance creation remains available.
    if (parsed.data.monitoring) {
      return reply.status(410).send({
        code: "URL_CHECK_WRITE_DEPRECATED",
        message:
          "Direct URL check writes are deprecated — manage checks through the ImporterConfig",
      });
    }

    try {
      const result = await createComponent(parsed.data, toActor(req));
      return reply.status(201).send(result);
    } catch (err) {
      return sendServiceError(reply, err);
    }
  });

  app.post("/components/:id/promote-to-platform", {
    preHandler: [app.verifySession, requireRole("product:create")],
  }, async (req: AuthenticatedRequest, reply: FastifyReply) => {
    const params = componentIdParam.safeParse(req.params);
    if (!params.success) return validationFailed(reply, params.error.issues);
    try {
      const result = await promoteComponentToPlatform(params.data.id, req.body, toActor(req));
      return reply.status(201).send(result);
    } catch (err) {
      return sendServiceError(reply, err);
    }
  });

  app.get("/components/:id", {
    preHandler: [app.verifySession],
  }, async (req: FastifyRequest, reply: FastifyReply) => {
    const params = componentIdParam.safeParse(req.params);
    if (!params.success) return validationFailed(reply, params.error.issues);
    const component = await getComponentById(params.data.id);
    if (!component) {
      return reply.status(404).send({ code: "NOT_FOUND", message: "Component not found" });
    }
    return reply.status(200).send({ component });
  });

  app.patch("/components/:id", {
    preHandler: [app.verifySession, requireRole("component:update")],
  }, async (req: AuthenticatedRequest, reply: FastifyReply) => {
    const params = componentIdParam.safeParse(req.params);
    if (!params.success) return validationFailed(reply, params.error.issues);
    const parsed = updateComponentSchema.safeParse(req.body);
    if (!parsed.success) {
      return validationFailed(reply, parsed.error.issues);
    }

    try {
      const result = await updateComponent(params.data.id, parsed.data, toActor(req));
      return reply.status(200).send({ component: result });
    } catch (err) {
      const error = err as { statusCode?: number; code?: string; message?: string };
      if (error.statusCode === 404) {
        return reply.status(404).send({ code: error.code ?? "NOT_FOUND", message: error.message ?? "Not found" });
      }
      throw err;
    }
  });

  // ADR-137 / spec 096: acknowledge a certificate change so its Needs-attention
  // entry clears. Idempotent; 404 unless the target is a Certificate Component.
  app.post("/components/:id/certificate/acknowledge", {
    preHandler: [app.verifySession, requireRole("component:update")],
  }, async (req: AuthenticatedRequest, reply: FastifyReply) => {
    const params = componentIdParam.safeParse(req.params);
    if (!params.success) return validationFailed(reply, params.error.issues);
    const body = acknowledgeCertificateBody.safeParse(req.body ?? {});
    if (!body.success) return validationFailed(reply, body.error.issues);

    try {
      const component = await acknowledgeCertificate(params.data.id, toActor(req));
      return reply.status(200).send({ component });
    } catch (err) {
      const error = err as { statusCode?: number; code?: string; message?: string };
      if (error.statusCode === 404) {
        return reply.status(404).send({ code: error.code ?? "NOT_FOUND", message: error.message ?? "Not found" });
      }
      throw err;
    }
  });

  app.get("/components", {
    preHandler: [app.verifySession],
  }, async (req: FastifyRequest, reply: FastifyReply) => {
    const parsed = listComponentsQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return validationFailed(reply, parsed.error.issues);
    }

    const result = await listComponents(parsed.data);
    return reply.status(200).send(result);
  });

  // Spec 076 / UX-EDGE-02: Hide an importer-added edge — records a durable
  // pair suppression and removes the junction row. EDITOR-gated; curated
  // edges are refused (409).
  app.post("/component-edge-suppressions", {
    preHandler: [app.verifySession, requireRole("component:edge:remove")],
  }, async (req: AuthenticatedRequest, reply: FastifyReply) => {
    const parsed = suppressEdgeSchema.safeParse(req.body);
    if (!parsed.success) {
      return validationFailed(reply, parsed.error.issues);
    }
    try {
      const result = await suppressComponentEdge(parsed.data, toActor(req));
      return reply.status(200).send(result);
    } catch (err) {
      return sendServiceError(reply, err);
    }
  });
}
