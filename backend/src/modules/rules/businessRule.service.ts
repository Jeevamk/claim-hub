import type { ClientSession, Types } from "mongoose";
import { CLAIM_PRIORITIES, evaluateExpression, isTruthy, type ClaimContext, type ClaimPriority } from "@claimhub/shared";
import { AppError } from "../../utils/AppError";
import { pageMeta } from "../../utils/pagination";
import { Product } from "../products/product.model";
import { BusinessRule, type BusinessRuleDoc } from "./businessRule.model";
import type { CreateRuleInput, UpdateRuleInput } from "./businessRule.validation";

const assertProductsExist = async (productIds: string[] | undefined) => {
  if (!productIds?.length) return;
  const found = await Product.countDocuments({ _id: { $in: productIds } });
  if (found !== new Set(productIds).size) throw new AppError(422, "INVALID_PRODUCT", "One or more products do not exist");
};

export const createRule = async (input: CreateRuleInput, actorId: string) => {
  await assertProductsExist(input.productIds);
  const rule = await BusinessRule.create({ ...input, createdBy: actorId, updatedBy: actorId });
  return rule.toJSON();
};

export const listRules = async (query: { page: number; limit: number; enabled?: boolean }) => {
  const filter = query.enabled === undefined ? {} : { enabled: query.enabled };
  const [items, total] = await Promise.all([
    BusinessRule.find(filter)
      .sort({ order: 1, createdAt: 1 })
      .skip((query.page - 1) * query.limit)
      .limit(query.limit)
      .lean(),
    BusinessRule.countDocuments(filter),
  ]);
  return { items, meta: pageMeta(query.page, query.limit, total) };
};

export const getRule = async (id: string) => {
  const rule = await BusinessRule.findById(id).lean();
  if (!rule) throw AppError.notFound("Business rule not found");
  return rule;
};

export const updateRule = async (id: string, input: UpdateRuleInput, actorId: string) => {
  await assertProductsExist(input.productIds);
  const rule = await BusinessRule.findByIdAndUpdate(
    id,
    { ...input, updatedBy: actorId },
    { returnDocument: "after", runValidators: true },
  ).lean();
  if (!rule) throw AppError.notFound("Business rule not found");
  return rule;
};

export const deleteRule = async (id: string) => {
  // Safe to delete: claims store the outcome (flags, documents) and the audit log records which rules fired
  const result = await BusinessRule.deleteOne({ _id: id });
  if (result.deletedCount === 0) throw AppError.notFound("Business rule not found");
};

export interface RuleOutcome {
  flags: string[];
  priority: ClaimPriority;
  extraDocuments: Array<{ key: string; label: string }>;
  applied: Array<{ ruleId: string; name: string }>;
}

const priorityRank = (priority: ClaimPriority) => CLAIM_PRIORITIES.indexOf(priority);

/**
 * Evaluates every enabled rule that applies to the product. Outcomes merge:
 * flags and documents accumulate, and the highest priority wins, so rule
 * order never changes the result.
 */
export const applyBusinessRules = async (
  productId: Types.ObjectId | string,
  context: ClaimContext,
  session?: ClientSession,
): Promise<RuleOutcome> => {
  const rules = (await BusinessRule.find({
    enabled: true,
    $or: [{ productIds: { $size: 0 } }, { productIds: productId }],
  })
    .sort({ order: 1, createdAt: 1 })
    .session(session ?? null)
    .lean()) as BusinessRuleDoc[];

  const outcome: RuleOutcome = { flags: [], priority: "normal", extraDocuments: [], applied: [] };

  for (const rule of rules) {
    if (!isTruthy(evaluateExpression(rule.condition, context as unknown as Record<string, unknown>))) continue;
    outcome.applied.push({ ruleId: String(rule._id), name: rule.name });

    for (const action of rule.actions) {
      if (action.type === "add_flag" && action.flag && !outcome.flags.includes(action.flag)) {
        outcome.flags.push(action.flag);
      } else if (action.type === "set_priority" && action.priority) {
        const priority = action.priority as ClaimPriority;
        if (priorityRank(priority) > priorityRank(outcome.priority)) outcome.priority = priority;
      } else if (action.type === "require_document" && action.documentKey) {
        if (!outcome.extraDocuments.some((doc) => doc.key === action.documentKey)) {
          outcome.extraDocuments.push({ key: action.documentKey, label: action.documentLabel ?? action.documentKey });
        }
      }
    }
  }

  return outcome;
};
