import { z } from "zod";
import { CLAIM_PRIORITIES, INSURANCE_TYPES } from "@claimhub/shared";
import { objectIdParam, paginationQuery, sortQuery } from "../../utils/pagination";
import { CLAIM_STATUSES } from "./claim.model";

// Answers are validated against the claim's pinned form version by the shared form engine
const answers = z.record(z.string(), z.unknown());

export const claimIdParams = z.object({ id: objectIdParam });

export const createClaimSchema = z.object({ policyId: objectIdParam });

export const updateAnswersSchema = z.object({ answers });

export const claimActionSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("approve"), note: z.string().trim().max(2000).optional() }),
  z.object({ type: z.literal("reject"), reason: z.string().trim().max(2000).optional() }),
  z.object({ type: z.literal("request_info"), message: z.string().trim().min(1).max(2000) }),
  z.object({ type: z.literal("escalate"), reason: z.string().trim().max(2000).optional() }),
]);

export const respondSchema = z.object({
  message: z.string().trim().min(1).max(2000),
  /** Optional corrected answers; validated in full against the pinned form */
  answers: answers.optional(),
});

export const assignSchema = z.object({ userId: objectIdParam });

const statusList = z
  .string()
  .transform((value) => value.split(",").map((s) => s.trim()).filter(Boolean))
  .pipe(z.array(z.enum(CLAIM_STATUSES)).min(1));

export const listClaimsQuery = z.object({
  ...paginationQuery,
  status: statusList.optional(),
  productId: objectIdParam.optional(),
  insuranceType: z.enum(INSURANCE_TYPES).optional(),
  priority: z.enum(CLAIM_PRIORITIES).optional(),
  /** Submission date range */
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  search: z.string().trim().max(50).optional(),
  /** actionable = claims my role can act on now; assigned = assigned to me */
  queue: z.enum(["actionable", "assigned"]).optional(),
  sort: sortQuery(["submittedAt", "createdAt", "amount", "dueAt", "claimNumber"], "-createdAt"),
});

export type CreateClaimInput = z.infer<typeof createClaimSchema>;
export type ClaimActionInput = z.infer<typeof claimActionSchema>;
export type RespondInput = z.infer<typeof respondSchema>;
export type ListClaimsQuery = z.infer<typeof listClaimsQuery>;
