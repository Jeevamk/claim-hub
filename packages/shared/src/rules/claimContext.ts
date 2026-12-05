import { evaluateExpression, type EvaluateOptions } from "../expressions/evaluate";
import { isTruthy } from "../expressions/operators";
import type { Expression } from "../expressions/types";
import { collectReferences, validateExpression, type ExpressionIssue } from "../expressions/validate";

export const INSURANCE_TYPES = ["vehicle", "property", "travel", "health"] as const;
export type InsuranceType = (typeof INSURANCE_TYPES)[number];

/** File types a product may ask for. Upload validation (step 7) enforces the same list. */
export const DOCUMENT_MIME_TYPES = ["application/pdf", "image/jpeg", "image/png", "image/webp"] as const;
export type DocumentMimeType = (typeof DOCUMENT_MIME_TYPES)[number];

export type VariableType = "number" | "date" | "text" | "boolean" | "list";

/**
 * Variables that product, workflow and business rules can read, besides
 * `answers.<fieldKey>` (any answer from the claim form). The rule builder UI
 * offers exactly these, and saved rules may not reference anything else.
 */
export const CLAIM_CONTEXT_VARIABLES = {
  claim: {
    amount: "number",
    incidentDate: "date",
    filedDate: "date",
    daysSinceIncident: "number",
  },
  policy: {
    status: "text", // "active" | "cancelled"
    startDate: "date",
    endDate: "date",
    sumInsured: "number",
  },
  product: {
    insuranceType: "text",
    maxClaimAmount: "number",
    deductible: "number",
    claimWindowDays: "number",
  },
} as const satisfies Record<string, Record<string, VariableType>>;

export interface ClaimContext {
  claim: { amount: number | null; incidentDate: string | null; filedDate: string; daysSinceIncident: number | null };
  policy: { status: string; startDate: string; endDate: string; sumInsured: number };
  product: { insuranceType: string; maxClaimAmount: number; deductible: number; claimWindowDays: number };
  answers: Record<string, unknown>;
}

export type VariableCatalog = Record<string, Record<string, VariableType>>;

/**
 * Workflows decide while a claim is being processed, so their rules can also
 * read processing facts: document verification, and the flags and priority
 * set by business rules at submission. Business rules decide facts
 * ("this claim needs senior approval"); workflows decide routing on them.
 */
export const WORKFLOW_CONTEXT_VARIABLES = {
  ...CLAIM_CONTEXT_VARIABLES,
  claim: {
    ...CLAIM_CONTEXT_VARIABLES.claim,
    documentsPending: "number",
    allDocumentsVerified: "boolean",
    flags: "list", // e.g. contains(claim.flags, "senior_approval")
    priority: "text", // low | normal | high | urgent
  },
} as const satisfies VariableCatalog;

export const CLAIM_PRIORITIES = ["low", "normal", "high", "urgent"] as const;
export type ClaimPriority = (typeof CLAIM_PRIORITIES)[number];

/**
 * Validates a rule expression written against the claim context: structure
 * first, then every variable must be a known `root.field` or `answers.<key>`.
 * Workflows extend the catalog with extra variables (e.g. claim.status).
 */
export const validateContextExpression = (
  expression: unknown,
  catalog: VariableCatalog = CLAIM_CONTEXT_VARIABLES,
): ExpressionIssue[] => {
  const issues = validateExpression(expression);
  if (issues.length) return issues;

  for (const name of collectReferences(expression as Expression).vars) {
    const [root, field, ...rest] = name.split(".");

    if (root === "answers") {
      if (!field || rest.length) issues.push({ path: "(root)", message: `Use answers.<fieldKey>, got "${name}"` });
      continue;
    }

    const fields = Object.hasOwn(catalog, root) ? catalog[root] : undefined;
    if (!fields) {
      issues.push({ path: "(root)", message: `Unknown variable "${name}"` });
    } else if (!field || rest.length || !Object.hasOwn(fields, field)) {
      issues.push({ path: "(root)", message: `Unknown variable "${name}"` });
    }
  }

  return issues;
};

export interface ContextRule {
  key: string;
  name: string;
  expression: Expression;
  message: string;
}

export interface RuleEvaluation {
  passed: boolean;
  failures: Array<Pick<ContextRule, "key" | "name" | "message">>;
}

/** Evaluates every rule (no short-circuit) so the customer sees all problems at once. */
export const evaluateRules = (
  rules: readonly ContextRule[],
  context: ClaimContext | Record<string, unknown>,
  options: EvaluateOptions = {},
): RuleEvaluation => {
  const failures = rules
    .filter((rule) => !isTruthy(evaluateExpression(rule.expression, context as Record<string, unknown>, options)))
    .map(({ key, name, message }) => ({ key, name, message }));
  return { passed: failures.length === 0, failures };
};

const op = (name: string, ...args: Expression[]): Expression => ({ op: name, args });
const v = (name: string): Expression => ({ var: name });

/** Sensible starting rules offered for every new product (fully editable). */
export const DEFAULT_ELIGIBILITY_RULES: ContextRule[] = [
  {
    key: "policyNotCancelled",
    name: "Policy not cancelled",
    expression: op("!=", v("policy.status"), "cancelled"),
    message: "The policy has been cancelled",
  },
  {
    key: "incidentInPolicyPeriod",
    name: "Incident within policy period",
    expression: op(
      "and",
      op(">=", v("claim.incidentDate"), v("policy.startDate")),
      op("<=", v("claim.incidentDate"), v("policy.endDate")),
    ),
    message: "The incident date is outside the policy period",
  },
  {
    key: "withinClaimWindow",
    name: "Filed within claim window",
    expression: op("<=", v("claim.daysSinceIncident"), v("product.claimWindowDays")),
    message: "The claim was filed too long after the incident",
  },
  {
    key: "withinSumInsured",
    name: "Within sum insured",
    expression: op("<=", v("claim.amount"), v("policy.sumInsured")),
    message: "The claimed amount exceeds the policy's sum insured",
  },
  {
    key: "withinProductLimit",
    name: "Within product limit",
    expression: op("<=", v("claim.amount"), v("product.maxClaimAmount")),
    message: "The claimed amount exceeds the product's maximum claim amount",
  },
];
