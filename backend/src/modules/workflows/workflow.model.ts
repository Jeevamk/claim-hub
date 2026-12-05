import { model, Schema, type InferSchemaType, type Types } from "mongoose";
import type { WorkflowDefinition } from "@claimhub/shared";
import { immutablePlugin } from "../../plugins/immutablePlugin";
import { organizationField, tenantPlugin } from "../../plugins/tenantPlugin";

export const WORKFLOW_STATUSES = ["active", "archived"] as const;

const draftSchema = new Schema(
  {
    definition: { type: Schema.Types.Mixed, required: true },
    revision: { type: Number, required: true, default: 1 },
    updatedAt: { type: Date, required: true, default: Date.now },
    updatedBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
  },
  { _id: false, minimize: false },
);

/** Same shape as Form: one editable draft plus a pointer to the latest published version. */
const workflowSchema = new Schema(
  {
    organizationId: organizationField,
    name: { type: String, required: true, trim: true, maxlength: 120 },
    description: { type: String, trim: true, maxlength: 1000 },
    status: { type: String, enum: WORKFLOW_STATUSES, default: "active", required: true },
    draft: { type: draftSchema, required: true },
    publishedRevision: { type: Number, required: true, default: 0 },
    latestVersion: { type: Number, required: true, default: 0 },
    latestVersionId: { type: Schema.Types.ObjectId, ref: "WorkflowVersion", default: null },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: true, versionKey: false, minimize: false },
);

workflowSchema.plugin(tenantPlugin);
workflowSchema.index({ organizationId: 1, name: 1 });

export type WorkflowDoc = InferSchemaType<typeof workflowSchema> & { draft: { definition: WorkflowDefinition } };
export const Workflow = model("Workflow", workflowSchema);

/** A frozen workflow. Claims in progress keep following the version they entered. */
const workflowVersionSchema = new Schema(
  {
    organizationId: organizationField,
    workflowId: { type: Schema.Types.ObjectId, ref: "Workflow", required: true, immutable: true },
    version: { type: Number, required: true, min: 1, immutable: true },
    definition: { type: Schema.Types.Mixed, required: true, immutable: true },
    changeNote: { type: String, trim: true, maxlength: 500 },
    publishedBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
    publishedAt: { type: Date, required: true, default: Date.now },
  },
  { versionKey: false, minimize: false },
);

workflowVersionSchema.plugin(tenantPlugin);
workflowVersionSchema.plugin(immutablePlugin, { modelName: "WorkflowVersion" });
workflowVersionSchema.index({ workflowId: 1, version: 1 }, { unique: true });

// Omit the Mixed (any) field first, otherwise "any & WorkflowDefinition" collapses to any
export type WorkflowVersionDoc = Omit<InferSchemaType<typeof workflowVersionSchema>, "definition"> & {
  _id: Types.ObjectId;
  definition: WorkflowDefinition;
};
export const WorkflowVersion = model("WorkflowVersion", workflowVersionSchema);
