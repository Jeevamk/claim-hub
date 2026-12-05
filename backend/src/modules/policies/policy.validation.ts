import { z } from "zod";
import { isIsoDate } from "@claimhub/shared";
import { objectIdParam, paginationQuery, sortQuery } from "../../utils/pagination";
import { POLICY_STATUSES } from "./policy.model";

const isoDate = z.string().refine(isIsoDate, { message: "Use a valid date (YYYY-MM-DD)" });

export const policyIdParams = z.object({ id: objectIdParam });

export const createPolicySchema = z
  .object({
    customerId: objectIdParam,
    productId: objectIdParam,
    startDate: isoDate,
    endDate: isoDate,
    sumInsured: z.number().positive(),
    insuredItem: z.string().trim().max(200).optional(),
  })
  .refine((p) => p.endDate > p.startDate, { message: "End date must be after the start date", path: ["endDate"] });

export const updatePolicySchema = z
  .object({
    endDate: isoDate,
    sumInsured: z.number().positive(),
    status: z.enum(POLICY_STATUSES),
    insuredItem: z.string().trim().max(200),
  })
  .partial()
  .refine((value) => Object.keys(value).length > 0, { message: "Provide at least one field" });

export const listPoliciesQuery = z.object({
  ...paginationQuery,
  search: z.string().trim().max(100).optional(),
  customerId: objectIdParam.optional(),
  productId: objectIdParam.optional(),
  status: z.enum(POLICY_STATUSES).optional(),
  sort: sortQuery(["policyNumber", "startDate", "endDate", "createdAt"], "-createdAt"),
});

export type CreatePolicyInput = z.infer<typeof createPolicySchema>;
export type UpdatePolicyInput = z.infer<typeof updatePolicySchema>;
export type ListPoliciesQuery = z.infer<typeof listPoliciesQuery>;
