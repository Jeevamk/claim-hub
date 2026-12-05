import type { ClientSession, QueryFilter } from "mongoose";
import { evaluateRules, startWorkflow, toIsoDate, validateSubmission, type ClaimContext } from "@claimhub/shared";
import { AppError } from "../../utils/AppError";
import { escapeRegex, pageMeta } from "../../utils/pagination";
import { diffAnswers, entityHistory, recordAudit } from "../audit/audit.service";
import { formatNumber, nextSequence } from "../counters/counter.model";
import { FormVersion } from "../forms/form.model";
import { getLatestVersion as getLatestFormVersion } from "../forms/form.service";
import { notify, staffWithRoles } from "../notifications/notification.service";
import { Policy } from "../policies/policy.model";
import { Product } from "../products/product.model";
import { User } from "../users/user.model";
import { checkFileAnswers, missingDocuments, resolveRequiredDocuments } from "../documents/document.requirements";
import { applyBusinessRules } from "../rules/businessRule.service";
import { WorkflowVersion, type WorkflowVersionDoc } from "../workflows/workflow.model";
import { getLatestVersion as getLatestWorkflowVersion } from "../workflows/workflow.service";
import { applyClaimAction, availableActions } from "./claim.actions";
import { buildClaimContext, stageFields, withProcessingFacts } from "./claim.context";
import {
  auditActor,
  documentFacts,
  loadFormSchema,
  loadPolicyAndProduct,
  mappedFacts,
  transaction,
  validationFailed,
  type ClaimActor,
} from "./claim.helpers";
import { Claim, type ClaimDoc } from "./claim.model";
import type { ListClaimsQuery, RespondInput } from "./claim.validation";

export type { ClaimActor } from "./claim.helpers";

/** Customers see only their own claims; staff never see other people's drafts. */
const visibilityFilter = (actor: ClaimActor): QueryFilter<ClaimDoc> =>
  actor.canReadAll ? { status: { $ne: "draft" } } : { customerId: actor.userId };

/* ------------------------------------------------------------------------ *
 * Drafts
 * ------------------------------------------------------------------------ */

/**
 * Starts a claim against one of the customer's policies. The claim is pinned
 * to the form version that is latest right now; publishing a newer version
 * later does not change what this customer is filling in.
 */
export const createDraft = async (policyId: string, actor: ClaimActor) => {
  const policy = await Policy.findOne({ _id: policyId, customerId: actor.userId }).lean();
  if (!policy) throw AppError.notFound("Policy not found");

  const product = await Product.findOne({
    _id: policy.productId,
    status: "active",
    formId: { $ne: null },
    workflowId: { $ne: null },
  }).lean();
  const formId = product?.formId;
  if (!product || !formId) throw new AppError(422, "PRODUCT_NOT_ACCEPTING_CLAIMS", "This product is not accepting claims");

  const formVersion = await getLatestFormVersion(formId);
  if (!formVersion) throw new AppError(422, "PRODUCT_NOT_ACCEPTING_CLAIMS", "This product is not accepting claims");

  return transaction(async (session) => {
    const [claim] = await Claim.create(
      [
        {
          customerId: actor.userId,
          policyId: policy._id,
          productId: product._id,
          insuranceType: product.insuranceType,
          formId,
          formVersionId: formVersion._id,
          formVersion: formVersion.version,
          currency: product.coverage.currency,
        },
      ],
      { session },
    );
    await recordAudit(
      [
        {
          entityType: "claim",
          entityId: claim._id,
          action: "claim.created",
          actor: auditActor(actor),
          details: { policyNumber: policy.policyNumber, formVersion: formVersion.version },
        },
      ],
      session,
    );
    return claim.toJSON();
  });
};

const loadOwnClaim = async (id: string, actor: ClaimActor, session?: ClientSession) => {
  const claim = await Claim.findOne({ _id: id, customerId: actor.userId }).session(session ?? null);
  if (!claim) throw AppError.notFound("Claim not found");
  return claim;
};

/** Saves draft answers. Incomplete is fine; wrong types are not. Every field change is audited. */
export const updateAnswers = async (id: string, answers: Record<string, unknown>, actor: ClaimActor) =>
  transaction(async (session) => {
    const claim = await loadOwnClaim(id, actor, session);
    if (claim.status !== "draft") throw new AppError(409, "INVALID_STATE", "Only draft claims can be edited");

    const schema = await loadFormSchema(claim.formVersionId, session);
    const result = validateSubmission(schema, answers, { mode: "draft" });
    if (!result.valid) throw validationFailed(result.errors);

    const changes = diffAnswers(claim.answers as Record<string, unknown>, result.data);
    claim.set("answers", result.data);
    await claim.save({ session });

    if (changes.length) {
      await recordAudit(
        [{ entityType: "claim", entityId: claim._id, action: "claim.answers_changed", actor: auditActor(actor), changes }],
        session,
      );
    }
    return claim.toJSON();
  });

export const deleteDraft = async (id: string, actor: ClaimActor) => {
  const result = await Claim.deleteOne({ _id: id, customerId: actor.userId, status: "draft" });
  if (result.deletedCount === 0) throw AppError.notFound("Draft claim not found");
};

/* ------------------------------------------------------------------------ *
 * Submission
 * ------------------------------------------------------------------------ */

/**
 * Submits a draft, all in one transaction:
 *  1. validate every answer against the pinned form version (same engine as the browser)
 *  2. check the product's eligibility rules against policy + claim facts
 *  3. apply business rules (flags, priority, extra documents)
 *  4. pin the latest published workflow version and start it
 *  5. audit everything and notify the customer and the first stage's staff
 * If any step fails, the claim stays a draft and nothing is written.
 */
export const submitClaim = async (id: string, actor: ClaimActor, now = new Date()) => {
  const claimNumber = formatNumber("CLM", await nextSequence("claim"), now.getUTCFullYear());

  return transaction(async (session) => {
    const claim = await loadOwnClaim(id, actor, session);
    if (claim.status !== "draft") throw new AppError(409, "INVALID_STATE", "This claim was already submitted");

    const schema = await loadFormSchema(claim.formVersionId, session);
    const validation = validateSubmission(schema, claim.answers, { mode: "submit", now });
    if (!validation.valid) throw validationFailed(validation.errors);

    const { policy, product } = await loadPolicyAndProduct(claim, session);
    const { amount, incidentDate } = mappedFacts(validation.data, product.fieldMapping);

    const context: ClaimContext = buildClaimContext({
      amount,
      incidentDate,
      filedDate: toIsoDate(now),
      answers: validation.data,
      policy,
      product,
    });

    const eligibility = evaluateRules(product.eligibilityRules, context, { now });
    if (!eligibility.passed) {
      throw new AppError(422, "NOT_ELIGIBLE", "This claim does not meet the product's eligibility rules", eligibility.failures);
    }

    // Every form file field must point at documents uploaded to this claim
    const fileErrors = await checkFileAnswers(schema, validation.data, claim._id, session);
    if (fileErrors.length) throw validationFailed(fileErrors);

    const requiredDocuments = resolveRequiredDocuments(product.requiredDocuments, context);
    const missing = await missingDocuments(claim._id, requiredDocuments, session);
    if (missing.length) {
      throw new AppError(422, "MISSING_DOCUMENTS", "Upload the required documents before submitting", missing);
    }

    const rules = await applyBusinessRules(product._id, context, session);

    const workflowVersion = product.workflowId ? await getLatestWorkflowVersion(product.workflowId) : null;
    if (!workflowVersion) throw new AppError(422, "PRODUCT_NOT_ACCEPTING_CLAIMS", "This product has no published workflow");

    const facts = {
      flags: rules.flags,
      priority: rules.priority,
      ...(await documentFacts({ _id: claim._id, requiredDocuments, extraDocuments: rules.extraDocuments }, session)),
    };
    const { state, event } = startWorkflow(workflowVersion.definition, withProcessingFacts(context, facts), { now });
    const decided = state.status === "approved" || state.status === "rejected";

    claim.set({
      claimNumber,
      status: state.status,
      workflow: state,
      workflowId: workflowVersion.workflowId,
      workflowVersionId: workflowVersion._id,
      workflowVersion: workflowVersion.version,
      answers: validation.data,
      amount,
      incidentDate,
      flags: rules.flags,
      priority: rules.priority,
      extraDocuments: rules.extraDocuments,
      requiredDocuments,
      eligibility,
      submittedAt: now,
      ...stageFields(workflowVersion.definition, state),
      ...(decided && {
        decision: { outcome: state.status, reason: `Decided automatically by workflow rule (${event.route})`, decidedBy: null },
        decidedAt: now,
      }),
    });
    await claim.save({ session });

    const base = { entityType: "claim", entityId: claim._id, actor: auditActor(actor) } as const;
    await recordAudit(
      [
        {
          ...base,
          action: "claim.submitted",
          details: { claimNumber, formVersion: claim.formVersion, workflowVersion: workflowVersion.version, amount },
        },
        ...(rules.applied.length
          ? [{ ...base, action: "claim.rules_applied", internal: true, details: { rules: rules.applied, flags: rules.flags, priority: rules.priority } }]
          : []),
        {
          ...base,
          action: decided ? `claim.${state.status}` : "claim.stage_entered",
          details: { toStage: claim.currentStage?.name ?? null, route: event.route },
          internal: !decided,
        },
      ],
      session,
    );

    await notify(
      [actor.userId],
      {
        type: decided ? (state.status === "approved" ? "claim_approved" : "claim_rejected") : "claim_submitted",
        title: decided ? `Claim ${claimNumber} ${state.status}` : `Claim ${claimNumber} received`,
        message: decided
          ? `Your claim was ${state.status}.`
          : `We received your claim and it is now with our team (${claim.currentStage?.name}).`,
        claimId: claim._id,
      },
      session,
    );
    if (!decided) {
      await notify(
        await staffWithRoles(claim.actionableRoles, session),
        {
          type: "claim_assigned",
          title: `New claim ${claimNumber}`,
          message: `A ${product.name} claim is waiting in "${claim.currentStage?.name}".`,
          claimId: claim._id,
        },
        session,
      );
    }

    return claim.toJSON();
  });
};

/* ------------------------------------------------------------------------ *
 * Information requests (customer side)
 * ------------------------------------------------------------------------ */

/** The customer answers an information request, optionally correcting answers. */
export const respondToInfoRequest = (id: string, input: RespondInput, actor: ClaimActor) =>
  applyClaimAction(id, { type: "provide_info", message: input.message, answers: input.answers }, actor);

/* ------------------------------------------------------------------------ *
 * Reading
 * ------------------------------------------------------------------------ */

export const listClaims = async (query: ListClaimsQuery, actor: ClaimActor) => {
  const filter: QueryFilter<ClaimDoc> = {};
  if (query.status) filter.status = { $in: query.status };
  if (query.productId) filter.productId = query.productId;
  if (query.insuranceType) filter.insuranceType = query.insuranceType;
  if (query.priority) filter.priority = query.priority;
  if (query.from || query.to) {
    filter.submittedAt = { ...(query.from && { $gte: query.from }), ...(query.to && { $lte: query.to }) };
  }
  if (query.search) {
    // Claim number for everyone; staff can also search by customer name or email
    const pattern = new RegExp(escapeRegex(query.search), "i");
    const customers = actor.canReadAll
      ? await User.find({ role: "customer", $or: [{ name: pattern }, { email: pattern }] }).select("_id").limit(200).lean()
      : [];
    filter.$or = [{ claimNumber: pattern }, ...(customers.length ? [{ customerId: { $in: customers.map((c) => c._id) } }] : [])];
  }
  if (query.queue === "actionable") {
    filter.status = "in_review";
    filter.actionableRoles = actor.role;
  }
  if (query.queue === "assigned") filter.assignedTo = actor.userId;

  // Applied last: visibility rules always win over query parameters
  const visibility = visibilityFilter(actor);
  const finalFilter = { $and: [filter, visibility] };

  const [items, total] = await Promise.all([
    Claim.find(finalFilter)
      .select("-answers -infoRequests -workflow")
      .populate([
        { path: "productId", select: "name code" },
        { path: "customerId", select: "name email" },
        { path: "assignedTo", select: "name" },
      ])
      .sort(query.sort)
      .skip((query.page - 1) * query.limit)
      .limit(query.limit)
      .lean(),
    Claim.countDocuments(finalFilter),
  ]);
  return { items, meta: pageMeta(query.page, query.limit, total) };
};

/** Everything a claim page needs: the claim, its pinned form, the workflow stage, my actions and the timeline. */
export const getClaimDetail = async (id: string, actor: ClaimActor) => {
  const claim = await Claim.findOne({ _id: id, ...visibilityFilter(actor) })
    .populate([
      { path: "productId", select: "name code insuranceType requiredDocuments" },
      { path: "policyId", select: "policyNumber startDate endDate sumInsured status" },
      { path: "customerId", select: "name email" },
      { path: "assignedTo", select: "name role" },
    ])
    .lean();
  if (!claim) throw AppError.notFound("Claim not found");

  const [formVersion, workflowVersion, history] = await Promise.all([
    FormVersion.findById(claim.formVersionId).select("version schema").lean(),
    claim.workflowVersionId
      ? WorkflowVersion.findById(claim.workflowVersionId).select("version definition").lean<WorkflowVersionDoc>()
      : null,
    entityHistory("claim", id, actor.canReadAll),
  ]);

  return {
    claim,
    formVersion,
    workflow: workflowVersion
      ? {
          version: workflowVersion.version,
          stages: workflowVersion.definition.stages.map((s) => ({ key: s.key, name: s.name, assigneeRoles: s.assigneeRoles })),
        }
      : null,
    actions: availableActions(claim as unknown as ClaimDoc, workflowVersion?.definition ?? null, actor),
    history,
  };
};
