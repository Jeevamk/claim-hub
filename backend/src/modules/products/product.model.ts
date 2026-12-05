import { model, Schema, type InferSchemaType } from "mongoose";
import { DOCUMENT_MIME_TYPES, INSURANCE_TYPES, type Expression } from "@claimhub/shared";
import { organizationField, tenantPlugin } from "../../plugins/tenantPlugin";

export const PRODUCT_STATUSES = ["active", "archived"] as const;

const eligibilityRuleSchema = new Schema(
  {
    key: { type: String, required: true },
    name: { type: String, required: true },
    // A JSON expression evaluated against the claim context (see @claimhub/shared)
    expression: { type: Schema.Types.Mixed, required: true },
    message: { type: String, required: true },
  },
  { _id: false },
);

const requiredDocumentSchema = new Schema(
  {
    key: { type: String, required: true },
    label: { type: String, required: true },
    description: { type: String },
    acceptedTypes: [{ type: String, enum: DOCUMENT_MIME_TYPES }],
    // Always required when true; otherwise required only when requiredWhen holds
    mandatory: { type: Boolean, required: true, default: true },
    requiredWhen: { type: Schema.Types.Mixed },
  },
  { _id: false },
);

const coverageSchema = new Schema(
  {
    currency: { type: String, required: true, default: "USD" },
    maxClaimAmount: { type: Number, required: true, min: 0 },
    deductible: { type: Number, required: true, default: 0, min: 0 },
    claimWindowDays: { type: Number, required: true, default: 30, min: 1 },
  },
  { _id: false },
);

const productSchema = new Schema(
  {
    organizationId: organizationField,
    name: { type: String, required: true, trim: true, maxlength: 120 },
    code: { type: String, required: true, uppercase: true, trim: true, maxlength: 20 },
    insuranceType: { type: String, enum: INSURANCE_TYPES, required: true },
    description: { type: String, trim: true, maxlength: 2000 },
    status: { type: String, enum: PRODUCT_STATUSES, default: "active", required: true },
    coverage: { type: coverageSchema, required: true },
    eligibilityRules: { type: [eligibilityRuleSchema], default: [] },
    requiredDocuments: { type: [requiredDocumentSchema], default: [] },
    // The claim form. Claims pin the form version that was latest when they started.
    formId: { type: Schema.Types.ObjectId, ref: "Form", default: null },
    // Which form answers carry the claim amount and incident date
    fieldMapping: {
      amount: { type: String },
      incidentDate: { type: String },
    },
    workflowId: { type: Schema.Types.ObjectId, ref: "Workflow", default: null },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
    updatedBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: true, versionKey: false },
);

productSchema.plugin(tenantPlugin);
// Codes are unique within an organization; two insurers may both have "VEH-STD"
productSchema.index({ organizationId: 1, code: 1 }, { unique: true });
productSchema.index({ organizationId: 1, formId: 1 });

export type ProductDoc = InferSchemaType<typeof productSchema> & {
  eligibilityRules: Array<{ key: string; name: string; expression: Expression; message: string }>;
};
export const Product = model("Product", productSchema);
