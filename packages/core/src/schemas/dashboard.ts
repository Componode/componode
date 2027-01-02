import { z } from "zod";
import { ATTENTION_KINDS } from "../constants/attention.js";
import { csvEnumParam, listParamsBaseSchema } from "./list-params.js";

/** GET /dashboard/attention (spec 119) on the ADR-130 list contract. */
export const listAttentionQuerySchema = listParamsBaseSchema
  .extend({
    sort: z.enum(["severity", "latest", "name"]).default("severity"),
    kind: csvEnumParam(ATTENTION_KINDS),
  })
  .strict();

export type ListAttentionQuery = z.infer<typeof listAttentionQuerySchema>;
