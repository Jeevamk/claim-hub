import { z } from "zod";
import { objectIdParam, paginationQuery, sortQuery } from "../../utils/pagination";
import { WORKFLOW_STATUSES } from "./workflow.model";

// The definition is checked by analyzeWorkflow (@claimhub/shared), which returns
// stage-level messages for the editor; here it is opaque JSON.
const definition = z.unknown();

export const workflowIdParams = z.object({ id: objectIdParam });
export const workflowVersionParams = z.object({ id: objectIdParam, version: z.coerce.number().int().positive() });

export const createWorkflowSchema = z.object({
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().max(1000).optional(),
  definition: definition.optional(),
});

export const updateWorkflowSchema = z
  .object({
    name: z.string().trim().min(2).max(120),
    description: z.string().trim().max(1000),
    status: z.enum(WORKFLOW_STATUSES),
  })
  .partial()
  .refine((value) => Object.keys(value).length > 0, { message: "Provide at least one field" });

export const saveWorkflowDraftSchema = z.object({
  definition,
  revision: z.number().int().positive(),
});

export const publishWorkflowSchema = z.object({
  revision: z.number().int().positive(),
  changeNote: z.string().trim().max(500).optional(),
});

/** A sample claim to run through the draft, e.g. { claim: { amount: 80000 }, product: { insuranceType: "vehicle" } } */
export const simulateSchema = z.object({
  context: z.record(z.string(), z.unknown()),
});

export const listWorkflowsQuery = z.object({
  ...paginationQuery,
  search: z.string().trim().max(100).optional(),
  status: z.enum(WORKFLOW_STATUSES).optional(),
  sort: sortQuery(["name", "updatedAt", "createdAt"], "-updatedAt"),
});

export type CreateWorkflowInput = z.infer<typeof createWorkflowSchema>;
export type UpdateWorkflowInput = z.infer<typeof updateWorkflowSchema>;
export type SaveWorkflowDraftInput = z.infer<typeof saveWorkflowDraftSchema>;
export type PublishWorkflowInput = z.infer<typeof publishWorkflowSchema>;
export type SimulateInput = z.infer<typeof simulateSchema>;
export type ListWorkflowsQuery = z.infer<typeof listWorkflowsQuery>;
