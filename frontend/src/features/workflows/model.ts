import type { WorkflowDefinition, WorkflowIssue, WorkflowRoute, WorkflowStage } from "@claimhub/shared";
import { keyFromLabel } from "@/features/forms/builder/model";

/**
 * Pure operations on a workflow definition, used by the workflow builder.
 * Like the form builder, every edit is one function from definition to definition.
 */

export const TARGET_LABELS: Record<string, string> = { approved: "Approve the claim", rejected: "Reject the claim" };

export const createStage = (definition: WorkflowDefinition): WorkflowStage => {
  const key = keyFromLabel("Review", new Set(definition.stages.map((s) => s.key)));
  return {
    key,
    name: "New stage",
    assigneeRoles: ["claims_officer"],
    requiredApprovals: 1,
    onApprove: [{ to: "approved" }],
    rejection: { allowed: true, requireReason: true },
    canRequestInfo: true,
  };
};

export const addStage = (definition: WorkflowDefinition): { definition: WorkflowDefinition; key: string } => {
  const stage = createStage(definition);
  return { definition: { ...definition, stages: [...definition.stages, stage] }, key: stage.key };
};

export const updateStage = (definition: WorkflowDefinition, key: string, patch: Partial<WorkflowStage>): WorkflowDefinition => ({
  ...definition,
  stages: definition.stages.map((stage) => {
    if (stage.key !== key) return stage;
    const next = { ...stage, ...patch } as Record<string, unknown>;
    // Optional settings switched off are removed, not stored as undefined
    for (const prop of ["approveWhen", "slaHours", "escalation", "description"]) if (next[prop] === undefined) delete next[prop];
    return next as unknown as WorkflowStage;
  }),
});

const retarget = (routes: WorkflowRoute[], from: string, to: string) => routes.map((route) => (route.to === from ? { ...route, to } : route));

/** Renames a stage and every route that leads to it. */
export const renameStage = (definition: WorkflowDefinition, from: string, to: string): WorkflowDefinition => ({
  entry: retarget(definition.entry, from, to),
  stages: definition.stages.map((stage) => ({ ...stage, key: stage.key === from ? to : stage.key, onApprove: retarget(stage.onApprove, from, to) })),
});

/**
 * Removes a stage. Routes that led to it are pointed at what the removed stage
 * led to by default, so the flow stays connected instead of breaking.
 */
export const removeStage = (definition: WorkflowDefinition, key: string): WorkflowDefinition => {
  const removed = definition.stages.find((s) => s.key === key);
  const fallback = removed?.onApprove.at(-1)?.to ?? "approved";
  const target = fallback === key ? "approved" : fallback;
  return {
    entry: retarget(definition.entry, key, target),
    stages: definition.stages.filter((s) => s.key !== key).map((stage) => ({ ...stage, onApprove: retarget(stage.onApprove, key, target) })),
  };
};

export const moveStage = (definition: WorkflowDefinition, key: string, delta: -1 | 1): WorkflowDefinition => {
  const i = definition.stages.findIndex((s) => s.key === key);
  const j = i + delta;
  if (i < 0 || j < 0 || j >= definition.stages.length) return definition;
  const stages = [...definition.stages];
  [stages[i], stages[j]] = [stages[j], stages[i]];
  return { ...definition, stages };
};

/** Which part of the workflow an analyzer issue is about ("entry", a stage key, or nothing). */
export const issueTarget = (definition: WorkflowDefinition, issue: WorkflowIssue): string | null => {
  if (issue.path.startsWith("entry")) return "entry";
  const match = /^stages\.(\d+)/.exec(issue.path);
  return match ? (definition.stages[Number(match[1])]?.key ?? null) : null;
};

/** Words for a route target: a stage's name or the outcome. */
export const targetName = (definition: WorkflowDefinition, to: string) => TARGET_LABELS[to] ?? definition.stages.find((s) => s.key === to)?.name ?? `Unknown stage "${to}"`;
