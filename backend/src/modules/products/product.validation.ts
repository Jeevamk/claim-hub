import { z } from "zod";
import {
  DOCUMENT_MIME_TYPES,
  expressionSchema,
  fieldKeySchema,
  INSURANCE_TYPES,
  validateContextExpression,
} from "@claimhub/shared";
import { objectIdParam, paginationQuery, sortQuery } from "../../utils/pagination";
import { PRODUCT_STATUSES } from "./product.model";

/** A rule expression over the claim context: shape + operators + known variables only. */
const contextExpression = expressionSchema.superRefine((expression, ctx) => {
  for (const issue of validateContextExpression(expression)) {
    ctx.addIssue({
      code: "custom",
      message: issue.message,
      path: issue.path === "(root)" ? [] : issue.path.split("."),
    });
  }
});

const eligibilityRule = z.object({
  key: fieldKeySchema,
  name: z.string().trim().min(1).max(120),
  expression: contextExpression,
  message: z.string().trim().min(1).max(200),
});

const requiredDocument = z.object({
  key: fieldKeySchema,
  label: z.string().trim().min(1).max(120),
  description: z.string().trim().max(500).optional(),
  acceptedTypes: z.array(z.enum(DOCUMENT_MIME_TYPES)).min(1).max(DOCUMENT_MIME_TYPES.length).default([...DOCUMENT_MIME_TYPES]),
  mandatory: z.boolean().default(true),
  requiredWhen: contextExpression.optional(),
});

const uniqueKeys = <T extends { key: string }>(items: T[]) => new Set(items.map((item) => item.key)).size === items.length;

const coverage = z.object({
  currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/, "Use a 3-letter currency code"),
  maxClaimAmount: z.number().positive(),
  deductible: z.number().min(0),
  claimWindowDays: z.number().int().min(1).max(3650),
});

const fieldMapping = z.object({ amount: fieldKeySchema, incidentDate: fieldKeySchema });

// No defaults here: shared by create and PATCH, and a PATCH must not reset omitted fields.
const productFields = {
  name: z.string().trim().min(2).max(120),
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9-]{2,20}$/, "Use 2-20 letters, numbers or hyphens"),
  insuranceType: z.enum(INSURANCE_TYPES),
  description: z.string().trim().max(2000),
  status: z.enum(PRODUCT_STATUSES),
  eligibilityRules: z
    .array(eligibilityRule)
    .max(30)
    .refine(uniqueKeys, { message: "Rule keys must be unique" }),
  requiredDocuments: z
    .array(requiredDocument)
    .max(30)
    .refine(uniqueKeys, { message: "Document keys must be unique" }),
  formId: objectIdParam.nullable(),
  fieldMapping: fieldMapping.nullable(),
  workflowId: objectIdParam.nullable(),
};

export const productIdParams = z.object({ id: objectIdParam });

export const createProductSchema = z
  .object({
    ...productFields,
    description: productFields.description.optional(),
    status: productFields.status.optional(),
    coverage: coverage.partial({ currency: true, deductible: true, claimWindowDays: true }),
    // Omitted = start from the platform's default eligibility rules
    eligibilityRules: productFields.eligibilityRules.optional(),
    requiredDocuments: productFields.requiredDocuments.optional(),
    formId: productFields.formId.optional(),
    fieldMapping: productFields.fieldMapping.optional(),
    workflowId: productFields.workflowId.optional(),
  })
  .refine((p) => p.coverage.deductible === undefined || p.coverage.deductible < p.coverage.maxClaimAmount, {
    message: "Deductible must be lower than the maximum claim amount",
    path: ["coverage", "deductible"],
  });

export const updateProductSchema = z
  .object({ ...productFields, coverage: coverage.partial() })
  .partial()
  .refine((value) => Object.keys(value).length > 0, { message: "Provide at least one field" });

export const listProductsQuery = z.object({
  ...paginationQuery,
  search: z.string().trim().max(100).optional(),
  insuranceType: z.enum(INSURANCE_TYPES).optional(),
  status: z.enum(PRODUCT_STATUSES).optional(),
  sort: sortQuery(["name", "code", "createdAt", "updatedAt"], "name"),
});

export type CreateProductInput = z.infer<typeof createProductSchema>;
export type UpdateProductInput = z.infer<typeof updateProductSchema>;
export type ListProductsQuery = z.infer<typeof listProductsQuery>;
