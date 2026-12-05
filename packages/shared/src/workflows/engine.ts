import { evaluateExpression, type EvaluateOptions } from "../expressions/evaluate";
import { isTruthy } from "../expressions/operators";
import { isTerminal, type WorkflowDefinition, type WorkflowRoute, type WorkflowStage } from "./schema";

/**
 * The workflow engine is a pure state machine: (definition, state, action,
 * actor, context) -> new state or a refusal. It never touches a database, so
 * the API, the tests and the visual editor's simulator all run the same rules,
 * and an unauthorized approval is refused by logic, not by a hidden button.
 */

export type WorkflowStatus = "in_review" | "info_requested" | "approved" | "rejected";

export interface WorkflowState {
  status: WorkflowStatus;
  /** Current stage; null once the claim reached an outcome */
  stageKey: string | null;
  /** Approvals collected in the current stage (parallel approval) */
  approvals: Array<{ userId: string; at: string }>;
  /** Everyone who approved any earlier stage (four-eyes principle) */
  approvedBy: string[];
  escalated: boolean;
  /** When the claim entered the current stage (SLA and escalation clock) */
  stageEnteredAt: string;
}

export interface WorkflowActor {
  userId: string;
  /** A staff role, or "system" for automatic actions such as SLA escalation */
  role: string;
}

export type WorkflowAction =
  | { type: "approve"; note?: string }
  | { type: "reject"; reason?: string }
  | { type: "request_info"; message: string }
  /** Claimant answered an information request (the caller checks it IS the claimant) */
  | { type: "provide_info" }
  | { type: "escalate"; reason?: string };

export interface WorkflowEvent {
  action: WorkflowAction["type"] | "start";
  fromStage: string | null;
  toStage: string | null;
  status: WorkflowStatus;
  /** Which route was taken, for the audit trail */
  route?: string;
}

export type TransitionResult =
  | { ok: true; state: WorkflowState; event: WorkflowEvent }
  | {
      ok: false;
      code: "INVALID_STATE" | "NOT_ASSIGNED" | "ALREADY_APPROVED" | "SEPARATION_OF_DUTIES" | "CONDITION_FAILED" | "NOT_ALLOWED" | "REASON_REQUIRED";
      message: string;
    };

export interface EngineOptions extends EvaluateOptions {
  now?: Date;
}

const refuse = (code: Extract<TransitionResult, { ok: false }>["code"], message: string): TransitionResult => ({
  ok: false,
  code,
  message,
});

const findStage = (definition: WorkflowDefinition, key: string | null): WorkflowStage | undefined =>
  definition.stages.find((stage) => stage.key === key);

const describeRoute = (route: WorkflowRoute) => route.label ?? (route.when === undefined ? "default" : `to ${route.to}`);

/** First route whose condition holds. Published workflows always end with a default route. */
export const resolveRoute = (routes: WorkflowRoute[], context: Record<string, unknown>, options: EngineOptions = {}) => {
  const route = routes.find((r) => r.when === undefined || isTruthy(evaluateExpression(r.when, context, options)));
  if (!route) throw new Error("No route matched; the workflow is missing a default route");
  return route;
};

/** Moves to a route's target: a new stage (fresh approvals) or a final outcome. */
const enter = (state: WorkflowState, route: WorkflowRoute, now: Date): WorkflowState => ({
  ...state,
  status: isTerminal(route.to) ? route.to : "in_review",
  stageKey: isTerminal(route.to) ? null : route.to,
  approvals: [],
  escalated: false,
  stageEnteredAt: now.toISOString(),
});

/** Where a newly submitted claim starts (or ends, if an entry rule decides it immediately). */
export const startWorkflow = (
  definition: WorkflowDefinition,
  context: Record<string, unknown>,
  options: EngineOptions = {},
): { state: WorkflowState; event: WorkflowEvent } => {
  const now = options.now ?? new Date();
  const route = resolveRoute(definition.entry, context, options);
  const blank: WorkflowState = { status: "in_review", stageKey: null, approvals: [], approvedBy: [], escalated: false, stageEnteredAt: now.toISOString() };
  const state = enter(blank, route, now);
  return { state, event: { action: "start", fromStage: null, toStage: state.stageKey, status: state.status, route: describeRoute(route) } };
};

/** Roles that may act in the stage right now (escalation widens the list). */
export const rolesForStage = (stage: WorkflowStage, escalated: boolean): string[] =>
  escalated && stage.escalation ? [...new Set([...stage.assigneeRoles, ...stage.escalation.toRoles])] : [...stage.assigneeRoles];

/** Whether this actor can act on the claim at all (used for work queues and UI buttons). */
export const canAct = (definition: WorkflowDefinition, state: WorkflowState, actor: WorkflowActor): boolean => {
  const stage = findStage(definition, state.stageKey);
  return Boolean(stage) && state.status === "in_review" && rolesForStage(stage!, state.escalated).includes(actor.role);
};

export const applyAction = (
  definition: WorkflowDefinition,
  state: WorkflowState,
  action: WorkflowAction,
  actor: WorkflowActor,
  context: Record<string, unknown>,
  options: EngineOptions = {},
): TransitionResult => {
  const now = options.now ?? new Date();
  const stage = findStage(definition, state.stageKey);

  if (state.status === "approved" || state.status === "rejected" || !stage) {
    return refuse("INVALID_STATE", `The claim is already ${state.status}`);
  }

  const event = (next: WorkflowState, route?: WorkflowRoute): TransitionResult => ({
    ok: true,
    state: next,
    event: { action: action.type, fromStage: stage.key, toStage: next.stageKey, status: next.status, route: route && describeRoute(route) },
  });

  // The claimant answering an information request
  if (action.type === "provide_info") {
    if (state.status !== "info_requested") return refuse("INVALID_STATE", "No information was requested");
    return event({ ...state, status: "in_review" });
  }

  // SLA escalation can be triggered by the system as well as by stage staff
  if (action.type === "escalate") {
    if (!stage.escalation) return refuse("NOT_ALLOWED", `Stage "${stage.name}" has no escalation configured`);
    if (state.escalated) return refuse("INVALID_STATE", "The claim is already escalated");
    if (actor.role !== "system" && !stage.assigneeRoles.includes(actor.role as never)) {
      return refuse("NOT_ASSIGNED", `Only ${stage.assigneeRoles.join(", ")} can act in stage "${stage.name}"`);
    }
    return event({ ...state, escalated: true });
  }

  if (state.status !== "in_review") return refuse("INVALID_STATE", "The claim is waiting for information from the claimant");
  if (!rolesForStage(stage, state.escalated).includes(actor.role)) {
    return refuse("NOT_ASSIGNED", `Your role cannot act in stage "${stage.name}"`);
  }

  switch (action.type) {
    case "request_info":
      if (!stage.canRequestInfo) return refuse("NOT_ALLOWED", `Stage "${stage.name}" cannot request more information`);
      return event({ ...state, status: "info_requested" });

    case "reject":
      if (!stage.rejection.allowed) return refuse("NOT_ALLOWED", `Claims cannot be rejected in stage "${stage.name}"`);
      if (stage.rejection.requireReason && !action.reason?.trim()) return refuse("REASON_REQUIRED", "A reason is required to reject");
      return event({ ...state, status: "rejected", stageKey: null, approvals: [] });

    case "approve": {
      if (state.approvals.some((a) => a.userId === actor.userId)) {
        return refuse("ALREADY_APPROVED", "You already approved this stage");
      }
      if (state.approvedBy.includes(actor.userId)) {
        return refuse("SEPARATION_OF_DUTIES", "You approved an earlier stage of this claim; another person must approve this one");
      }
      if (stage.approveWhen && !isTruthy(evaluateExpression(stage.approveWhen.condition, context, options))) {
        return refuse("CONDITION_FAILED", stage.approveWhen.message);
      }

      const approvals = [...state.approvals, { userId: actor.userId, at: now.toISOString() }];
      if (approvals.length < stage.requiredApprovals) {
        // Parallel approval: wait for the remaining approvers
        return event({ ...state, approvals });
      }

      const route = resolveRoute(stage.onApprove, context, options);
      const approvedBy = [...new Set([...state.approvedBy, ...approvals.map((a) => a.userId)])];
      return event(enter({ ...state, approvedBy }, route, now), route);
    }
  }
};

export interface SimulationStep {
  stageKey: string;
  stageName: string;
  route: string;
}

/**
 * Previews the path a claim with this context would take if every stage
 * approved. Used by the workflow editor to test routing conditions.
 */
export const simulateWorkflow = (
  definition: WorkflowDefinition,
  context: Record<string, unknown>,
  options: EngineOptions = {},
): { steps: SimulationStep[]; outcome: "approved" | "rejected" } => {
  const steps: SimulationStep[] = [];
  let route = resolveRoute(definition.entry, context, options);

  // Bounded by the number of stages: published workflows are acyclic
  for (let guard = 0; !isTerminal(route.to) && guard <= definition.stages.length; guard++) {
    const stage = findStage(definition, route.to)!;
    steps.push({ stageKey: stage.key, stageName: stage.name, route: describeRoute(route) });
    route = resolveRoute(stage.onApprove, context, options);
  }

  return { steps, outcome: isTerminal(route.to) ? route.to : "rejected" };
};
