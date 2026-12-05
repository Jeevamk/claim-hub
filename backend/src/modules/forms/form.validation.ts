import { z } from "zod";
import { objectIdParam, paginationQuery, sortQuery } from "../../utils/pagination";
import { FORM_STATUSES } from "./form.model";

// The form definition itself is checked by analyzeFormSchema from @claimhub/shared,
// which gives field-level messages the builder can show; here it is opaque JSON.
const formDefinition = z.unknown();

export const formIdParams = z.object({ id: objectIdParam });
export const formVersionParams = z.object({ id: objectIdParam, version: z.coerce.number().int().positive() });

export const createFormSchema = z.object({
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().max(1000).optional(),
  schema: formDefinition.optional(),
});

export const updateFormSchema = z
  .object({
    name: z.string().trim().min(2).max(120),
    description: z.string().trim().max(1000),
    status: z.enum(FORM_STATUSES),
  })
  .partial()
  .refine((value) => Object.keys(value).length > 0, { message: "Provide at least one field" });

export const saveDraftSchema = z.object({
  schema: formDefinition,
  /** The draft revision this edit is based on (optimistic concurrency) */
  revision: z.number().int().positive(),
});

export const publishSchema = z.object({
  /** Publish exactly the revision the admin reviewed, not a newer one */
  revision: z.number().int().positive(),
  changeNote: z.string().trim().max(500).optional(),
});

export const listFormsQuery = z.object({
  ...paginationQuery,
  search: z.string().trim().max(100).optional(),
  status: z.enum(FORM_STATUSES).optional(),
  sort: sortQuery(["name", "updatedAt", "createdAt"], "-updatedAt"),
});

export type CreateFormInput = z.infer<typeof createFormSchema>;
export type UpdateFormInput = z.infer<typeof updateFormSchema>;
export type SaveDraftInput = z.infer<typeof saveDraftSchema>;
export type PublishInput = z.infer<typeof publishSchema>;
export type ListFormsQuery = z.infer<typeof listFormsQuery>;
