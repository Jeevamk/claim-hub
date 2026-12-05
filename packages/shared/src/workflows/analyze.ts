import type { Expression } from "../expressions/types";
import { validateContextExpression, WORKFLOW_CONTEXT_VARIABLES } from "../rules/claimContext";
import { isTerminal, workflowDefinitionSchema, type WorkflowDefinition, type WorkflowRoute } from "./schema";

export interface WorkflowIssue {
  path: string;
  code:
    | "INVALID_STRUCTURE"
    | "DUPLICATE_KEY"
    | "INVALID_EXPRESSION"
    | "UNKNOWN_TARGET"
    | "MISSING_DEFAULT_ROUTE"
    | "UNREACHABLE_ROUTE"
    | "UNREACHABLE_STAGE"
    | "CIRCULAR_ROUTE"
    | "NO_APPROVAL_PATH"
    | "INVALID_ESCALATION";
  message: string;
}

export type WorkflowAnalysis =
  | { valid: true; definition: WorkflowDefinition; issues: [] }
  | { valid: false; definition?: WorkflowDefinition; issues: WorkflowIssue[] };

/**
 * Checks a workflow before it is saved or published:
 *  - every route points at a real stage or an outcome
 *  - each route list ends with an unconditional fallback (claims never get stuck)
 *  - every stage is reachable, and approvals never loop back (stages form a DAG)
 *  - at least one path ends in "approved"
 *  - conditions only use known claim variables
 */
export const analyzeWorkflow = (input: unknown): WorkflowAnalysis => {
  const parsed = workflowDefinitionSchema.safeParse(input);
  if (!parsed.success) {
    return {
      valid: false,
      issues: parsed.error.issues.map((issue) => ({
        path: issue.path.map(String).join("."),
        code: "INVALID_STRUCTURE",
        message: issue.message,
      })),
    };
  }

  const definition = parsed.data;
  const issues: WorkflowIssue[] = [];
  const stageKeys = new Set<string>();

  definition.stages.forEach((stage, i) => {
    if (stageKeys.has(stage.key)) {
      issues.push({ path: `stages.${i}.key`, code: "DUPLICATE_KEY", message: `Stage key "${stage.key}" is used more than once` });
    }
    stageKeys.add(stage.key);
  });

  const checkExpression = (expression: Expression | undefined, path: string) => {
    if (expression === undefined) return;
    for (const issue of validateContextExpression(expression, WORKFLOW_CONTEXT_VARIABLES)) {
      issues.push({
        path: issue.path === "(root)" ? path : `${path}.${issue.path}`,
        code: "INVALID_EXPRESSION",
        message: issue.message,
      });
    }
  };

  const checkRoutes = (routes: WorkflowRoute[], path: string) => {
    routes.forEach((route, i) => {
      if (!isTerminal(route.to) && !stageKeys.has(route.to)) {
        issues.push({ path: `${path}.${i}.to`, code: "UNKNOWN_TARGET", message: `Route leads to unknown stage "${route.to}"` });
      }
      checkExpression(route.when, `${path}.${i}.when`);

      if (route.when === undefined && i < routes.length - 1) {
        issues.push({
          path: `${path}.${i + 1}`,
          code: "UNREACHABLE_ROUTE",
          message: "Routes after an unconditional route can never be used",
        });
      }
    });

    if (routes[routes.length - 1].when !== undefined) {
      issues.push({
        path: `${path}.${routes.length - 1}`,
        code: "MISSING_DEFAULT_ROUTE",
        message: "The last route must have no condition, so every claim has somewhere to go",
      });
    }
  };

  checkRoutes(definition.entry, "entry");
  definition.stages.forEach((stage, i) => {
    checkRoutes(stage.onApprove, `stages.${i}.onApprove`);
    checkExpression(stage.approveWhen?.condition, `stages.${i}.approveWhen.condition`);

    if (stage.escalation && stage.slaHours && stage.escalation.afterHours < stage.slaHours) {
      issues.push({
        path: `stages.${i}.escalation.afterHours`,
        code: "INVALID_ESCALATION",
        message: "Escalation should happen at or after the stage's SLA",
      });
    }
  });

  // Graph checks only make sense once every target exists
  if (issues.some((issue) => issue.code === "UNKNOWN_TARGET" || issue.code === "DUPLICATE_KEY")) {
    return { valid: false, definition, issues };
  }

  const next = new Map(definition.stages.map((stage) => [stage.key, stage.onApprove.map((route) => route.to)]));

  // Reachability from the entry routes
  const reachable = new Set<string>();
  const stack = definition.entry.map((route) => route.to).filter((to) => !isTerminal(to));
  while (stack.length) {
    const key = stack.pop()!;
    if (reachable.has(key)) continue;
    reachable.add(key);
    stack.push(...next.get(key)!.filter((to) => !isTerminal(to)));
  }
  definition.stages.forEach((stage, i) => {
    if (!reachable.has(stage.key)) {
      issues.push({ path: `stages.${i}`, code: "UNREACHABLE_STAGE", message: `No route leads to stage "${stage.key}"` });
    }
  });

  // Approvals must always move forward: a cycle would let a claim bounce between stages forever
  const state = new Map<string, "visiting" | "done">();
  const path: string[] = [];
  const reported = new Set<string>();
  const visit = (key: string) => {
    state.set(key, "visiting");
    path.push(key);
    for (const to of next.get(key)!) {
      if (isTerminal(to)) continue;
      if (state.get(to) === "visiting") {
        const cycle = [...path.slice(path.indexOf(to)), to];
        const signature = [...new Set(cycle)].sort().join("|");
        if (!reported.has(signature)) {
          reported.add(signature);
          issues.push({ path: "stages", code: "CIRCULAR_ROUTE", message: `Approval routes loop: ${cycle.join(" → ")}` });
        }
      } else if (!state.has(to)) {
        visit(to);
      }
    }
    path.pop();
    state.set(key, "done");
  };
  for (const stage of definition.stages) if (!state.has(stage.key)) visit(stage.key);

  const allTargets = [...definition.entry, ...definition.stages.flatMap((stage) => stage.onApprove)].map((route) => route.to);
  if (!allTargets.includes("approved")) {
    issues.push({ path: "stages", code: "NO_APPROVAL_PATH", message: 'No route ever leads to "approved"' });
  }

  return issues.length ? { valid: false, definition, issues } : { valid: true, definition, issues: [] };
};
