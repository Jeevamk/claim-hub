import { z } from "zod";
import { CLAIM_PRIORITIES, expressionSchema, fieldKeySchema, validateContextExpression } from "@claimhub/shared";
import { objectIdParam, paginationQuery } from "../../utils/pagination";

const condition = expressionSchema.superRefine((expression, ctx) => {
  for (const issue of validateContextExpression(expression)) {
    ctx.addIssue({ code: "custom", message: issue.message, path: issue.path === "(root)" ? [] : issue.path.split(".") });
  }
});

const action = z.discriminatedUnion("type", [
  z.object({ type: z.literal("add_flag"), flag: z.string().trim().regex(/^[a-z][a-z0-9_]{1,40}$/, "Flags use lowercase letters, numbers and _") }),
  z.object({ type: z.literal("set_priority"), priority: z.enum(CLAIM_PRIORITIES) }),
  z.object({ type: z.literal("require_document"), documentKey: fieldKeySchema, documentLabel: z.string().trim().min(1).max(120) }),
]);

const ruleFields = {
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().max(500),
  enabled: z.boolean(),
  productIds: z.array(objectIdParam).max(50),
  condition,
  actions: z.array(action).min(1).max(10),
  order: z.number().int().min(0).max(10_000),
};

export const ruleIdParams = z.object({ id: objectIdParam });

export const createRuleSchema = z.object({
  ...ruleFields,
  description: ruleFields.description.optional(),
  enabled: ruleFields.enabled.optional(),
  productIds: ruleFields.productIds.optional(),
  order: ruleFields.order.optional(),
});

export const updateRuleSchema = z
  .object(ruleFields)
  .partial()
  .refine((value) => Object.keys(value).length > 0, { message: "Provide at least one field" });

export const listRulesQuery = z.object({
  ...paginationQuery,
  enabled: z
    .enum(["true", "false"])
    .transform((value) => value === "true")
    .optional(),
});

export type CreateRuleInput = z.infer<typeof createRuleSchema>;
export type UpdateRuleInput = z.infer<typeof updateRuleSchema>;
export type RuleAction = z.infer<typeof action>;
