import { z } from "zod";
import { expressionSchema, fieldKeySchema } from "../forms/schema";

/**
 * An approval workflow is a set of stages connected by routes. Like forms, it
 * is stored as JSON and versioned; a claim keeps the exact version it entered.
 *
 *   entry ──▶ [officer review] ──approve──▶ amount > 50k? ──▶ [senior approval] ──▶ approved
 *                                                   └──────────────────────────────▶ approved
 */

/**
 * Staff roles that can be assigned to a stage. Organization admins are
 * deliberately excluded: whoever designs the approval rules does not approve claims.
 */
export const WORKFLOW_ROLES = ["claims_officer", "reviewer"] as const;
export type WorkflowRole = (typeof WORKFLOW_ROLES)[number];

/** Terminal outcomes a route can lead to instead of another stage. */
export const TERMINAL_TARGETS = ["approved", "rejected"] as const;
export type TerminalTarget = (typeof TERMINAL_TARGETS)[number];

const stageKeySchema = fieldKeySchema.refine((key) => !(TERMINAL_TARGETS as readonly string[]).includes(key), {
  message: '"approved" and "rejected" are reserved outcomes',
});

/**
 * Routes are checked in order; the first whose condition holds wins, and the
 * last one must be unconditional so a claim can never get stuck.
 */
export const routeSchema = z.object({
  when: expressionSchema.optional(),
  /** A stage key, or "approved" / "rejected" to finish the claim */
  to: z.string().min(1).max(64),
  label: z.string().trim().max(120).optional(),
});

export const stageSchema = z.object({
  key: stageKeySchema,
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(500).optional(),
  /** Who may act on claims in this stage */
  assigneeRoles: z.array(z.enum(WORKFLOW_ROLES)).min(1).max(WORKFLOW_ROLES.length),
  /** Parallel approval: this many different people must approve before the claim moves on */
  requiredApprovals: z.number().int().min(1).max(5).default(1),
  /** Approval condition, e.g. "all documents verified" before anyone can approve */
  approveWhen: z
    .object({ condition: expressionSchema, message: z.string().trim().min(1).max(200) })
    .optional(),
  /** Where the claim goes once the stage is approved */
  onApprove: z.array(routeSchema).min(1).max(10),
  rejection: z
    .object({
      allowed: z.boolean().default(true),
      requireReason: z.boolean().default(true),
    })
    .default({ allowed: true, requireReason: true }),
  canRequestInfo: z.boolean().default(true),
  /** Target time to act on a claim in this stage (drives SLA dashboards) */
  slaHours: z.number().int().min(1).max(24 * 90).optional(),
  /** When a claim sits too long, more roles may act on it */
  escalation: z
    .object({
      afterHours: z.number().int().min(1).max(24 * 90),
      toRoles: z.array(z.enum(WORKFLOW_ROLES)).min(1).max(WORKFLOW_ROLES.length),
    })
    .optional(),
});

export const workflowDefinitionSchema = z.object({
  /** Routes evaluated when a claim is submitted: picks the first stage (or an outcome) */
  entry: z.array(routeSchema).min(1).max(10),
  stages: z.array(stageSchema).min(1).max(20),
});

export type WorkflowRoute = z.infer<typeof routeSchema>;
export type WorkflowStage = z.infer<typeof stageSchema>;
export type WorkflowDefinition = z.infer<typeof workflowDefinitionSchema>;
/** The JSON accepted from clients (before defaults are applied) */
export type WorkflowDefinitionInput = z.input<typeof workflowDefinitionSchema>;

export const isTerminal = (target: string): target is TerminalTarget =>
  (TERMINAL_TARGETS as readonly string[]).includes(target);
