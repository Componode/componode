import {
  CERTIFICATE_CATEGORY,
  CERTIFICATE_RESOURCE_TYPE,
  isCertificateChangePending,
} from "@componode/core";
import { db } from "../db/connection.js";
import { writeEntityChange, type Actor } from "./audit-service.js";

function notFound(): Error {
  return Object.assign(new Error("Certificate component not found"), {
    statusCode: 404,
    code: "NOT_FOUND",
  });
}

/**
 * Acknowledge a certificate change (ADR-137 item 7). Sets
 * `details.acknowledgedAt` — the dashboard shows a CERTIFICATE_CHANGED
 * attention item only while `changedAt > acknowledgedAt` — and records the
 * acknowledgement in the audit trail. Idempotent: acknowledging an already
 * acknowledged change is a no-op with no duplicate audit row.
 */
export async function acknowledgeCertificate(componentId: string, actor: Actor) {
  return db.transaction().execute(async (trx) => {
    const component = await trx
      .selectFrom("components")
      .select(["id", "slug", "name", "category", "resourceType", "details"])
      .where("id", "=", componentId)
      .forUpdate()
      .executeTakeFirst();
    if (
      !component ||
      component.category !== CERTIFICATE_CATEGORY ||
      component.resourceType !== CERTIFICATE_RESOURCE_TYPE
    ) {
      throw notFound();
    }

    const details = (component.details ?? {}) as Record<string, unknown>;
    const changedAt = typeof details.changedAt === "string" ? details.changedAt : null;
    const acknowledgedAt =
      typeof details.acknowledgedAt === "string" ? details.acknowledgedAt : null;
    if (changedAt === null || !isCertificateChangePending({ changedAt, acknowledgedAt })) {
      return { id: component.id, slug: component.slug, name: component.name, details };
    }

    const now = new Date().toISOString();
    const next = { ...details, acknowledgedAt: now };
    await trx
      .updateTable("components")
      .set({ details: next, updatedAt: now })
      .where("id", "=", componentId)
      .execute();
    await writeEntityChange(
      {
        entityType: "component",
        entityId: componentId,
        action: "certificate.acknowledged",
        changes: { changedAt, acknowledgedAt: now },
        actor,
      },
      trx,
    );
    return { id: component.id, slug: component.slug, name: component.name, details: next };
  });
}
