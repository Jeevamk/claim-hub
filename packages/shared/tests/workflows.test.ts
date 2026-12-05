import { describe, expect, it } from "vitest";
import {
  analyzeWorkflow,
  applyAction,
  canAct,
  simulateWorkflow,
  startWorkflow,
  workflowDefinitionSchema,
  type WorkflowAction,
  type WorkflowActor,
  type WorkflowDefinition,
  type WorkflowDefinitionInput,
  type WorkflowState,
} from "../src";
import { op, v } from "./fixtures";

const standardInput: WorkflowDefinitionInput = {
  entry: [
    { when: op("==", v("product.insuranceType"), "travel"), to: "fastTrack", label: "Travel claims" },
    { to: "triage" },
  ],
  stages: [
    {
      key: "triage",
      name: "Officer review",
      assigneeRoles: ["claims_officer"],
      approveWhen: { condition: op("==", v("claim.allDocumentsVerified"), true), message: "Verify all documents first" },
      onApprove: [{ when: op(">", v("claim.amount"), 50000), to: "seniorApproval", label: "High value" }, { to: "approved" }],
      slaHours: 48,
      escalation: { afterHours: 72, toRoles: ["reviewer"] },
    },
    {
      key: "seniorApproval",
      name: "Senior approval",
      assigneeRoles: ["reviewer"],
      requiredApprovals: 2,
      onApprove: [{ to: "approved" }],
    },
    {
      key: "fastTrack",
      name: "Fast track",
      assigneeRoles: ["claims_officer"],
      canRequestInfo: false,
      rejection: { allowed: true, requireReason: false },
      onApprove: [{ to: "approved" }],
    },
  ],
};
const standard: WorkflowDefinition = workflowDefinitionSchema.parse(standardInput);

const officer: WorkflowActor = { userId: "officer-1", role: "claims_officer" };
const officer2: WorkflowActor = { userId: "officer-2", role: "claims_officer" };
const reviewer1: WorkflowActor = { userId: "reviewer-1", role: "reviewer" };
const reviewer2: WorkflowActor = { userId: "reviewer-2", role: "reviewer" };
const system: WorkflowActor = { userId: "system", role: "system" };

const context = (amount = 10000, overrides: { insuranceType?: string; allDocumentsVerified?: boolean } = {}) => ({
  claim: { amount, allDocumentsVerified: overrides.allDocumentsVerified ?? true },
  product: { insuranceType: overrides.insuranceType ?? "vehicle" },
});

const start = (ctx = context(), definition = standard) => startWorkflow(definition, ctx).state;

/** Applies actions in order, failing the test if any is refused. */
const run = (state: WorkflowState, steps: Array<[WorkflowAction, WorkflowActor]>, ctx = context(), definition = standard) =>
  steps.reduce((current, [action, actor]) => {
    const result = applyAction(definition, current, action, actor, ctx);
    if (!result.ok) throw new Error(`${action.type} refused: ${result.message}`);
    return result.state;
  }, state);

const approve: WorkflowAction = { type: "approve" };

describe("analyzeWorkflow", () => {
  it("accepts a valid workflow", () => {
    expect(analyzeWorkflow(standardInput).issues).toEqual([]);
  });

  const withStages = (stages: unknown[], entry: unknown[] = [{ to: "a" }]) => analyzeWorkflow({ entry, stages });
  const stage = (key: string, onApprove: unknown[], extra = {}) => ({ key, name: key, assigneeRoles: ["claims_officer"], onApprove, ...extra });
  const codes = (result: ReturnType<typeof analyzeWorkflow>) => result.issues.map((i) => i.code);

  it("rejects routes to unknown stages", () => {
    const result = withStages([stage("a", [{ to: "ghost" }])]);
    expect(result.issues[0]).toMatchObject({ code: "UNKNOWN_TARGET", path: "stages.0.onApprove.0.to" });
  });

  it("requires an unconditional last route and flags routes after it", () => {
    const missingDefault = withStages([stage("a", [{ when: op(">", v("claim.amount"), 1), to: "approved" }])]);
    const deadRoute = withStages([stage("a", [{ to: "approved" }, { to: "rejected" }])]);

    expect(codes(missingDefault)).toEqual(["MISSING_DEFAULT_ROUTE"]);
    expect(codes(deadRoute)).toEqual(["UNREACHABLE_ROUTE"]);
  });

  it("detects stages no claim can reach", () => {
    const result = withStages([stage("a", [{ to: "approved" }]), stage("orphan", [{ to: "approved" }])]);
    expect(result.issues[0]).toMatchObject({ code: "UNREACHABLE_STAGE", message: 'No route leads to stage "orphan"' });
  });

  it("detects approval routes that loop", () => {
    const result = withStages([
      stage("a", [{ to: "b" }]),
      stage("b", [{ when: op(">", v("claim.amount"), 5), to: "a" }, { to: "approved" }]),
    ]);
    expect(result.issues).toContainEqual({ path: "stages", code: "CIRCULAR_ROUTE", message: "Approval routes loop: a → b → a" });
  });

  it("requires some path to approval", () => {
    expect(codes(withStages([stage("a", [{ to: "rejected" }])]))).toEqual(["NO_APPROVAL_PATH"]);
  });

  it("validates conditions against the workflow variables", () => {
    const result = withStages([stage("a", [{ when: op("==", v("user.role"), "x"), to: "approved" }, { to: "approved" }])]);
    expect(result.issues[0]).toMatchObject({ code: "INVALID_EXPRESSION", message: 'Unknown variable "user.role"' });
  });

  it("rejects reserved and duplicate stage keys", () => {
    expect(codes(withStages([stage("approved", [{ to: "approved" }])]))).toContain("INVALID_STRUCTURE");
    expect(codes(withStages([stage("a", [{ to: "approved" }]), stage("a", [{ to: "approved" }])]))).toContain("DUPLICATE_KEY");
  });

  it("requires escalation to come at or after the SLA", () => {
    const result = withStages([stage("a", [{ to: "approved" }], { slaHours: 48, escalation: { afterHours: 24, toRoles: ["reviewer"] } })]);
    expect(codes(result)).toEqual(["INVALID_ESCALATION"]);
  });
});

describe("startWorkflow: conditional entry routing", () => {
  it("routes by insurance type", () => {
    expect(start(context(100, { insuranceType: "travel" })).stageKey).toBe("fastTrack");
    expect(start(context(100, { insuranceType: "vehicle" })).stageKey).toBe("triage");
  });

  it("can finish a claim immediately (automatic rejection rule)", () => {
    const definition = workflowDefinitionSchema.parse({
      entry: [{ when: op(">", v("claim.amount"), 1_000_000), to: "rejected" }, { to: "a" }],
      stages: [{ key: "a", name: "A", assigneeRoles: ["claims_officer"], onApprove: [{ to: "approved" }] }],
    });
    const { state, event } = startWorkflow(definition, context(2_000_000));
    expect(state).toMatchObject({ status: "rejected", stageKey: null });
    expect(event.action).toBe("start");
  });
});

describe("applyAction", () => {
  it("approves a normal claim in one step", () => {
    const result = applyAction(standard, start(), approve, officer, context());
    expect(result).toMatchObject({ ok: true, state: { status: "approved", stageKey: null }, event: { fromStage: "triage", route: "default" } });
  });

  it("enforces approval conditions", () => {
    const result = applyAction(standard, start(), approve, officer, context(100, { allDocumentsVerified: false }));
    expect(result).toEqual({ ok: false, code: "CONDITION_FAILED", message: "Verify all documents first" });
  });

  it("routes high-value claims to a stage needing two different approvers", () => {
    const ctx = context(80000);
    let state = run(start(ctx), [[approve, officer]], ctx);
    expect(state).toMatchObject({ status: "in_review", stageKey: "seniorApproval" });

    state = run(state, [[approve, reviewer1]], ctx);
    expect(state).toMatchObject({ stageKey: "seniorApproval", approvals: [{ userId: "reviewer-1" }] });

    expect(applyAction(standard, state, approve, reviewer1, ctx)).toMatchObject({ ok: false, code: "ALREADY_APPROVED" });

    state = run(state, [[approve, reviewer2]], ctx);
    expect(state.status).toBe("approved");
  });

  it("refuses roles not assigned to the stage", () => {
    const state = run(start(context(80000)), [[approve, officer]], context(80000));
    expect(applyAction(standard, state, approve, officer2, context(80000))).toMatchObject({ ok: false, code: "NOT_ASSIGNED" });
    expect(applyAction(standard, start(), approve, { userId: "c", role: "customer" }, context())).toMatchObject({ ok: false, code: "NOT_ASSIGNED" });
  });

  it("does not let the same person approve two stages (four-eyes)", () => {
    const twoOfficerStages = workflowDefinitionSchema.parse({
      entry: [{ to: "first" }],
      stages: [
        { key: "first", name: "First", assigneeRoles: ["claims_officer"], onApprove: [{ to: "second" }] },
        { key: "second", name: "Second", assigneeRoles: ["claims_officer"], onApprove: [{ to: "approved" }] },
      ],
    });
    const state = run(start(context(), twoOfficerStages), [[approve, officer]], context(), twoOfficerStages);

    expect(applyAction(twoOfficerStages, state, approve, officer, context())).toMatchObject({ ok: false, code: "SEPARATION_OF_DUTIES" });
    expect(applyAction(twoOfficerStages, state, approve, officer2, context())).toMatchObject({ ok: true, state: { status: "approved" } });
  });

  it("requires a rejection reason when configured, then finishes the claim", () => {
    expect(applyAction(standard, start(), { type: "reject" }, officer, context())).toMatchObject({ ok: false, code: "REASON_REQUIRED" });

    const rejected = run(start(), [[{ type: "reject", reason: "Not covered" }, officer]]);
    expect(rejected).toMatchObject({ status: "rejected", stageKey: null });
    expect(applyAction(standard, rejected, approve, officer, context())).toMatchObject({ ok: false, code: "INVALID_STATE" });
  });

  it("pauses for information requests until the claimant responds", () => {
    const waiting = run(start(), [[{ type: "request_info", message: "Send photos" }, officer]]);
    expect(waiting.status).toBe("info_requested");
    expect(applyAction(standard, waiting, approve, officer, context())).toMatchObject({ ok: false, code: "INVALID_STATE" });

    const resumed = run(waiting, [[{ type: "provide_info" }, { userId: "customer-1", role: "customer" }]]);
    expect(resumed).toMatchObject({ status: "in_review", stageKey: "triage" });
  });

  it("respects stages that cannot request information", () => {
    const fast = start(context(100, { insuranceType: "travel" }));
    expect(applyAction(standard, fast, { type: "request_info", message: "x" }, officer, context())).toMatchObject({ ok: false, code: "NOT_ALLOWED" });
  });

  it("widens who can act once a claim is escalated", () => {
    const state = start();
    expect(canAct(standard, state, reviewer1)).toBe(false);

    const escalated = run(state, [[{ type: "escalate", reason: "SLA breached" }, system]]);
    expect(escalated.escalated).toBe(true);
    expect(canAct(standard, escalated, reviewer1)).toBe(true);
    expect(applyAction(standard, escalated, approve, reviewer1, context())).toMatchObject({ ok: true, state: { status: "approved" } });

    const fast = start(context(100, { insuranceType: "travel" }));
    expect(applyAction(standard, fast, { type: "escalate" }, system, context())).toMatchObject({ ok: false, code: "NOT_ALLOWED" });
  });
});

describe("simulateWorkflow", () => {
  it("previews each claim's route", () => {
    expect(simulateWorkflow(standard, context(80000))).toEqual({
      steps: [
        { stageKey: "triage", stageName: "Officer review", route: "default" },
        { stageKey: "seniorApproval", stageName: "Senior approval", route: "High value" },
      ],
      outcome: "approved",
    });
    expect(simulateWorkflow(standard, context(100, { insuranceType: "travel" })).steps.map((s) => s.stageKey)).toEqual(["fastTrack"]);
  });
});
