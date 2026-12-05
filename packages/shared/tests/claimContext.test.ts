import { describe, expect, it } from "vitest";
import {
  DEFAULT_ELIGIBILITY_RULES,
  evaluateRules,
  validateContextExpression,
  type ClaimContext,
} from "../src";
import { op, v } from "./fixtures";

const context = (overrides: { claim?: Partial<ClaimContext["claim"]>; policy?: Partial<ClaimContext["policy"]> } = {}): ClaimContext => ({
  claim: { amount: 4000, incidentDate: "2026-03-01", filedDate: "2026-03-10", daysSinceIncident: 9, ...overrides.claim },
  policy: { status: "active", startDate: "2026-01-01", endDate: "2026-12-31", sumInsured: 20000, ...overrides.policy },
  product: { insuranceType: "vehicle", maxClaimAmount: 10000, deductible: 250, claimWindowDays: 30 },
  answers: { incidentType: "collision" },
});

describe("validateContextExpression", () => {
  it("accepts known variables and form answers", () => {
    expect(validateContextExpression(op("and", op(">", v("claim.amount"), 5000), op("==", v("answers.incidentType"), "theft")))).toEqual([]);
  });

  it("rejects unknown roots, unknown fields and nested answers", () => {
    const messages = (expression: unknown) => validateContextExpression(expression).map((i) => i.message);

    expect(messages(v("user.password"))).toEqual(['Unknown variable "user.password"']);
    expect(messages(v("policy.premium"))).toEqual(['Unknown variable "policy.premium"']);
    expect(messages(v("claim"))).toEqual(['Unknown variable "claim"']);
    expect(messages(v("answers.a.b"))).toEqual(['Use answers.<fieldKey>, got "answers.a.b"']);
  });

  it("reports structural problems first", () => {
    expect(validateContextExpression(op("exec", 1))[0].message).toBe('Unknown operator "exec"');
  });

  it("accepts an extended catalog (used by workflows)", () => {
    expect(validateContextExpression(v("claim.status"), { claim: { status: "text" } })).toEqual([]);
  });

  it("validates every default rule", () => {
    for (const rule of DEFAULT_ELIGIBILITY_RULES) expect(validateContextExpression(rule.expression)).toEqual([]);
  });
});

describe("evaluateRules with the default eligibility rules", () => {
  const failing = (ctx: ClaimContext) => evaluateRules(DEFAULT_ELIGIBILITY_RULES, ctx).failures.map((f) => f.key);

  it("passes a normal claim", () => {
    expect(evaluateRules(DEFAULT_ELIGIBILITY_RULES, context())).toEqual({ passed: true, failures: [] });
  });

  it.each([
    [{ policy: { status: "cancelled" } }, "policyNotCancelled"],
    [{ claim: { incidentDate: "2025-12-31" } }, "incidentInPolicyPeriod"],
    [{ claim: { daysSinceIncident: 45 } }, "withinClaimWindow"],
    [{ claim: { amount: 15000 } }, "withinProductLimit"],
  ])("fails %j", (overrides, key) => {
    expect(failing(context(overrides))).toEqual([key]);
  });

  it("reports every failure at once", () => {
    expect(failing(context({ claim: { amount: 25000 }, policy: { status: "cancelled" } }))).toEqual([
      "policyNotCancelled",
      "withinSumInsured",
      "withinProductLimit",
    ]);
  });

  it("fails closed when a value is missing", () => {
    expect(failing(context({ claim: { amount: null } }))).toEqual(["withinSumInsured", "withinProductLimit"]);
  });
});
