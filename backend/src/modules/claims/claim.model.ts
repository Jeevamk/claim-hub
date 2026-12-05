import { model, Schema, type InferSchemaType, type Types } from "mongoose";
import { CLAIM_PRIORITIES, INSURANCE_TYPES, type WorkflowState } from "@claimhub/shared";
import { organizationField, tenantPlugin } from "../../plugins/tenantPlugin";

export const CLAIM_STATUSES = ["draft", "in_review", "info_requested", "approved", "rejected"] as const;
export type ClaimStatus = (typeof CLAIM_STATUSES)[number];

/** The workflow engine's state, stored as-is so it can be handed straight back to the engine. */
const workflowStateSchema = new Schema(
  {
    status: { type: String, required: true },
    stageKey: { type: String, default: null },
    approvals: [{ _id: false, userId: String, at: String }],
    approvedBy: [String],
    escalated: { type: Boolean, required: true, default: false },
    stageEnteredAt: { type: String, required: true },
  },
  { _id: false },
);

const infoRequestSchema = new Schema({
  message: { type: String, required: true },
  requestedBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
  requestedAt: { type: Date, required: true },
  response: { type: String },
  respondedAt: { type: Date },
});

const claimSchema = new Schema(
  {
    organizationId: organizationField,
    // Assigned at submission; drafts have none
    claimNumber: { type: String, default: null },
    customerId: { type: Schema.Types.ObjectId, ref: "User", required: true, immutable: true },
    policyId: { type: Schema.Types.ObjectId, ref: "Policy", required: true, immutable: true },
    productId: { type: Schema.Types.ObjectId, ref: "Product", required: true, immutable: true },
    insuranceType: { type: String, enum: INSURANCE_TYPES, required: true, immutable: true },

    // Version pinning: the exact form the claim is filled in, and the exact
    // workflow it follows. Later publishes never change these.
    formId: { type: Schema.Types.ObjectId, ref: "Form", required: true, immutable: true },
    formVersionId: { type: Schema.Types.ObjectId, ref: "FormVersion", required: true, immutable: true },
    formVersion: { type: Number, required: true, immutable: true },
    workflowId: { type: Schema.Types.ObjectId, ref: "Workflow", default: null },
    workflowVersionId: { type: Schema.Types.ObjectId, ref: "WorkflowVersion", default: null },
    workflowVersion: { type: Number, default: null },

    answers: { type: Schema.Types.Mixed, default: () => ({}) },
    // Copied from the answers (via the product's field mapping) for dashboards, sorting and reports
    amount: { type: Number, default: null },
    incidentDate: { type: String, default: null },
    currency: { type: String, required: true },

    status: { type: String, enum: CLAIM_STATUSES, required: true, default: "draft" },
    workflow: { type: workflowStateSchema, default: null },
    currentStage: { type: new Schema({ key: String, name: String }, { _id: false }), default: null },
    /** Roles that can act right now: drives work queues */
    actionableRoles: [{ type: String }],
    assignedTo: { type: Schema.Types.ObjectId, ref: "User", default: null },
    /** SLA target for the current stage */
    dueAt: { type: Date, default: null },
    /** When the current stage escalates automatically */
    escalationDueAt: { type: Date, default: null },

    // Business rule outcomes
    flags: [{ type: String }],
    priority: { type: String, enum: CLAIM_PRIORITIES, required: true, default: "normal" },
    extraDocuments: [{ _id: false, key: String, label: String }],
    /** Product documents that applied when the claim was submitted (snapshot) */
    requiredDocuments: [{ _id: false, key: String, label: String }],

    eligibility: {
      type: new Schema(
        { passed: Boolean, failures: [{ _id: false, key: String, name: String, message: String }] },
        { _id: false },
      ),
      default: null,
    },
    infoRequests: { type: [infoRequestSchema], default: [] },
    decision: {
      type: new Schema(
        {
          outcome: { type: String, enum: ["approved", "rejected"] },
          reason: String,
          decidedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
        },
        { _id: false },
      ),
      default: null,
    },
    submittedAt: { type: Date, default: null },
    decidedAt: { type: Date, default: null },
  },
  {
    timestamps: true,
    // Two people acting on the same claim at once: the second save fails with
    // a VersionError (HTTP 409) instead of silently overwriting the first.
    optimisticConcurrency: true,
    minimize: false,
  },
);

claimSchema.plugin(tenantPlugin);
claimSchema.index(
  { organizationId: 1, claimNumber: 1 },
  { unique: true, partialFilterExpression: { claimNumber: { $type: "string" } } },
);
claimSchema.index({ organizationId: 1, status: 1, submittedAt: -1 });
claimSchema.index({ organizationId: 1, customerId: 1, createdAt: -1 });
claimSchema.index({ organizationId: 1, status: 1, actionableRoles: 1 });
claimSchema.index({ organizationId: 1, dueAt: 1 });
claimSchema.index({ status: 1, "workflow.escalated": 1, escalationDueAt: 1 });

export type ClaimDoc = InferSchemaType<typeof claimSchema> & {
  _id: Types.ObjectId;
  answers: Record<string, unknown>;
  workflow: WorkflowState | null;
};
export const Claim = model("Claim", claimSchema);
