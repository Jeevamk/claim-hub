import type { ClientSession } from "mongoose";
import {
  applyAction,
  rolesForStage,
  toIsoDate,
  validateSubmission,
  type WorkflowDefinition,
  type WorkflowEvent,
  type WorkflowState,
} from "@claimhub/shared";
import { runAsSystem, runInOrganization } from "../../context/requestContext";
import { AppError } from "../../utils/AppError";
import { diffAnswers, recordAudit, type AuditEntry } from "../audit/audit.service";
import { hasPermissions, type Role } from "../auth/permissions";
import { notify, staffWithRoles } from "../notifications/notification.service";
import { User } from "../users/user.model";
import { WorkflowVersion } from "../workflows/workflow.model";
import { buildClaimContext, stageFields, withProcessingFacts } from "./claim.context";
import {
  auditActor,
  documentFacts,
  loadFormSchema,
  loadPolicyAndProduct,
  mappedFacts,
  SYSTEM_ACTOR,
  transaction,
  validationFailed,
  type ClaimActor,
} from "./claim.helpers";
import { Claim, type ClaimDoc } from "./claim.model";
import type { ClaimActionInput } from "./claim.validation";

export type ClaimActionRequest =
  | ClaimActionInput
  | { type: "provide_info"; message: string; answers?: Record<string, unknown> };

/** How each engine refusal maps to HTTP. Unauthorized approvals are 403s decided by workflow logic. */
const REFUSAL_STATUS: Record<string, number> = {
  NOT_ASSIGNED: 403,
  SEPARATION_OF_DUTIES: 403,
  ALREADY_APPROVED: 409,
  INVALID_STATE: 409,
  CONDITION_FAILED: 422,
  NOT_ALLOWED: 422,
  REASON_REQUIRED: 400,
};

const stageName = (definition: WorkflowDefinition, key: string | null) =>
  definition.stages.find((stage) => stage.key === key)?.name ?? null;

/**
 * Applies one workflow action to a claim inside a transaction:
 * load the claim's PINNED workflow version, ask the engine, persist the new
 * state, then write the audit trail and notifications. Optimistic concurrency
 * on the claim makes two simultaneous actions on the same claim safe.
 */
export const applyClaimAction = (id: string, request: ClaimActionRequest, actor: ClaimActor, now = new Date()) =>
  transaction(async (session) => {
    const isCustomer = request.type === "provide_info";
    const claim = await Claim.findOne(
      isCustomer ? { _id: id, customerId: actor.userId } : { _id: id, status: { $ne: "draft" } },
    ).session(session);
    if (!claim) throw AppError.notFound("Claim not found");
    if (!claim.workflow || !claim.workflowVersionId) throw new AppError(409, "INVALID_STATE", "This claim has not been submitted");

    const workflowVersion = await WorkflowVersion.findById(claim.workflowVersionId).session(session).lean();
    if (!workflowVersion) throw AppError.unprocessable("The claim's workflow version is missing");
    const definition = workflowVersion.definition;
    const { policy, product } = await loadPolicyAndProduct(claim, session);

    // A customer answering an information request may also correct answers
    let answers = claim.answers as Record<string, unknown>;
    let changes: ReturnType<typeof diffAnswers> = [];
    if (request.type === "provide_info" && request.answers) {
      if (claim.status !== "info_requested") throw new AppError(409, "INVALID_STATE", "No information was requested");
      const validation = validateSubmission(await loadFormSchema(claim.formVersionId, session), request.answers, { mode: "submit", now });
      if (!validation.valid) throw validationFailed(validation.errors);
      changes = diffAnswers(answers, validation.data);
      answers = validation.data;
    }
    const { amount, incidentDate } = mappedFacts(answers, product.fieldMapping);

    const context = withProcessingFacts(
      buildClaimContext({ amount, incidentDate, filedDate: toIsoDate(claim.submittedAt ?? now), answers, policy, product }),
      { flags: claim.flags, priority: claim.priority, ...(await documentFacts(claim.toObject(), session)) },
    );

    const engineAction = request.type === "provide_info" ? { type: "provide_info" as const } : request;
    const currentState = claim.toObject().workflow as unknown as WorkflowState;
    const result = applyAction(definition, currentState, engineAction, { userId: actor.userId, role: actor.role }, context, { now });
    if (!result.ok) throw new AppError(REFUSAL_STATUS[result.code] ?? 422, result.code, result.message);

    const { state, event } = result;
    const stageChanged = event.toStage !== event.fromStage;
    const decided = state.status === "approved" || state.status === "rejected";

    claim.set({ workflow: state, status: state.status, answers, amount, incidentDate, ...stageFields(definition, state) });
    if (stageChanged) claim.set("assignedTo", null);
    if (decided) {
      claim.set({
        decision: {
          outcome: state.status,
          reason: request.type === "reject" ? request.reason : request.type === "approve" ? request.note : undefined,
          decidedBy: actor.role === "system" ? null : actor.userId,
        },
        decidedAt: now,
      });
    }

    let requesterId: unknown = null;
    if (request.type === "request_info") {
      claim.infoRequests.push({ message: request.message, requestedBy: actor.userId, requestedAt: now });
    } else if (request.type === "provide_info") {
      const open = [...claim.infoRequests].reverse().find((r) => !r.respondedAt);
      if (open) {
        open.response = request.message;
        open.respondedAt = now;
        requesterId = open.requestedBy;
      }
    }

    await claim.save({ session });
    await recordOutcome(claim, definition, request, event, actor, { changes, requesterId, stageChanged }, session);
    return claim.toJSON();
  });

/** Audit entries and notifications for one action. Customers see decisions, not internal steps. */
const recordOutcome = async (
  claim: InstanceType<typeof Claim>,
  definition: WorkflowDefinition,
  request: ClaimActionRequest,
  event: WorkflowEvent,
  actor: ClaimActor,
  extra: { changes: ReturnType<typeof diffAnswers>; requesterId: unknown; stageChanged: boolean },
  session: ClientSession,
) => {
  const base = { entityType: "claim", entityId: claim._id, actor: auditActor(actor) };
  const from = stageName(definition, event.fromStage);
  const to = stageName(definition, event.toStage);
  const entries: AuditEntry[] = [];
  const claimRef = { claimId: claim._id };
  const number = claim.claimNumber;

  switch (request.type) {
    case "approve":
      if (claim.status === "approved") {
        entries.push({ ...base, action: "claim.approved", details: { stage: from, note: request.note } });
        await notify([claim.customerId], { type: "claim_approved", title: `Claim ${number} approved`, message: "Your claim was approved.", ...claimRef }, session);
      } else if (extra.stageChanged) {
        entries.push({ ...base, action: "claim.stage_approved", internal: true, details: { stage: from, toStage: to, route: event.route, note: request.note } });
        await notify(
          await staffWithRoles(claim.actionableRoles, session),
          { type: "claim_assigned", title: `Claim ${number} needs action`, message: `The claim moved to "${to}".`, ...claimRef },
          session,
        );
      } else {
        const required = definition.stages.find((s) => s.key === event.fromStage)?.requiredApprovals ?? 1;
        entries.push({
          ...base,
          action: "claim.approval_recorded",
          internal: true,
          details: { stage: from, approvals: claim.workflow?.approvals.length, required, note: request.note },
        });
      }
      break;

    case "reject":
      entries.push({ ...base, action: "claim.rejected", details: { stage: from, reason: request.reason } });
      await notify(
        [claim.customerId],
        { type: "claim_rejected", title: `Claim ${number} rejected`, message: request.reason ? `Reason: ${request.reason}` : "Your claim was rejected.", ...claimRef },
        session,
      );
      break;

    case "request_info":
      entries.push({ ...base, action: "claim.info_requested", details: { stage: from, message: request.message } });
      await notify(
        [claim.customerId],
        { type: "info_requested", title: `More information needed for ${number}`, message: request.message, ...claimRef },
        session,
      );
      break;

    case "provide_info":
      if (extra.changes.length) entries.push({ ...base, action: "claim.answers_changed", changes: extra.changes });
      entries.push({ ...base, action: "claim.info_provided", details: { message: request.message } });
      if (extra.requesterId) {
        await notify(
          [extra.requesterId as string],
          { type: "info_provided", title: `Customer replied on ${number}`, message: request.message, ...claimRef },
          session,
        );
      }
      break;

    case "escalate": {
      entries.push({ ...base, action: "claim.escalated", internal: true, details: { stage: from, reason: request.reason } });
      const stage = definition.stages.find((s) => s.key === event.fromStage);
      await notify(
        await staffWithRoles(stage?.escalation?.toRoles ?? [], session),
        { type: "claim_escalated", title: `Claim ${number} escalated`, message: `"${from}" passed its time limit and needs attention.`, ...claimRef },
        session,
      );
      break;
    }
  }

  await recordAudit(entries, session);
};

/** Assigns a claim to a specific person who can act in its current stage. */
export const assignClaim = (id: string, assigneeId: string, actor: ClaimActor) =>
  transaction(async (session) => {
    const claim = await Claim.findOne({ _id: id, status: "in_review" }).session(session);
    if (!claim) throw AppError.notFound("Claim not found or not in review");

    const assignee = await User.findOne({ _id: assigneeId, isActive: true, role: { $in: claim.actionableRoles as Role[] } })
      .select("name")
      .session(session)
      .lean();
    if (!assignee) {
      throw new AppError(422, "INVALID_ASSIGNEE", "The assignee must be an active user who can act in the current stage");
    }

    claim.set("assignedTo", assignee._id);
    await claim.save({ session });
    await recordAudit(
      [{ entityType: "claim", entityId: claim._id, action: "claim.assigned", actor: auditActor(actor), internal: true, details: { assignee: assignee.name } }],
      session,
    );
    await notify(
      [assignee._id],
      { type: "claim_assigned", title: `Claim ${claim.claimNumber} assigned to you`, message: `Stage: ${claim.currentStage?.name}`, claimId: claim._id },
      session,
    );
    return claim.toJSON();
  });

/**
 * People a claim can be assigned to: active users whose role can act in its
 * current stage. Lets officers assign without needing access to the user list.
 */
export const listAssignees = async (id: string) => {
  const claim = await Claim.findOne({ _id: id, status: "in_review" }).select("actionableRoles").lean();
  if (!claim) throw AppError.notFound("Claim not found or not in review");
  return User.find({ isActive: true, role: { $in: claim.actionableRoles as Role[] } })
    .select("name role")
    .sort({ name: 1 })
    .lean();
};

/**
 * Escalates every claim whose stage passed its escalation time. Runs on a
 * timer; each claim is escalated inside its own organization's context.
 */
export const escalateOverdueClaims = async (now = new Date()) => {
  const overdue = await runAsSystem(() =>
    Claim.find({ status: "in_review", "workflow.escalated": false, escalationDueAt: { $lte: now } })
      .select("_id organizationId")
      .limit(500)
      .lean(),
  );

  let escalated = 0;
  for (const claim of overdue) {
    try {
      await runInOrganization(String(claim.organizationId), () =>
        applyClaimAction(String(claim._id), { type: "escalate", reason: "Stage time limit exceeded" }, SYSTEM_ACTOR, now),
      );
      escalated += 1;
    } catch (error) {
      console.error(`Could not escalate claim ${claim._id}:`, error);
    }
  }
  return escalated;
};

/** The actions this user may take on this claim right now (drives the buttons in the UI). */
export const availableActions = (claim: ClaimDoc, definition: WorkflowDefinition | null, actor: ClaimActor): string[] => {
  if (!actor.canReadAll) {
    if (claim.status === "draft") return ["edit", "submit", "delete"];
    return claim.status === "info_requested" ? ["respond"] : [];
  }
  if (!definition || !claim.workflow || claim.status !== "in_review") return [];

  const role = actor.role as Role;
  const actions: string[] = hasPermissions(role, ["claim:assign"]) ? ["assign"] : [];
  const stage = definition.stages.find((s) => s.key === claim.workflow!.stageKey);
  if (!stage || !rolesForStage(stage, claim.workflow.escalated).includes(role)) return actions;

  if (hasPermissions(role, ["claim:decide"])) {
    actions.push("approve");
    if (stage.rejection.allowed) actions.push("reject");
  }
  if (stage.canRequestInfo) actions.push("request_info");
  if (stage.escalation && !claim.workflow.escalated) actions.push("escalate");
  return actions;
};
