import { z } from "zod";
import { ATTENTION_KINDS } from "../constants/attention.js";
import { listParamsBaseSchema, splitCsvParam } from "./list-params.js";

/** GET /dashboard/attention (spec 119) on the ADR-130 list contract. */
export const listAttentionQuerySchema = listParamsBaseSchema
  .extend({
    sort: z.enum(["severity", "latest", "name"]).default("severity"),
    kind: z
      .union([z.string(), z.array(z.string())])
      .transform(splitCsvParam)
      .pipe(z.array(z.enum(ATTENTION_KINDS)))
      .optional(),
  })
  .strict();

export type ListAttentionQuery = z.infer<typeof listAttentionQuerySchema>;
