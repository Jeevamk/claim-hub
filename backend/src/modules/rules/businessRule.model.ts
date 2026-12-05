import { model, Schema, type InferSchemaType, type Types } from "mongoose";
import { CLAIM_PRIORITIES, type Expression } from "@claimhub/shared";
import { organizationField, tenantPlugin } from "../../plugins/tenantPlugin";

export const RULE_ACTION_TYPES = ["add_flag", "set_priority", "require_document"] as const;

/**
 * Organization-wide rules evaluated when a claim is submitted, e.g.
 *   "amount > 50,000"            -> add flag "senior_approval"
 *   "incident type is theft"     -> require document "policeReport"
 *   "vehicle older than 10 years" -> set priority "high"
 * Rules only record facts on the claim; workflows route on those facts
 * (contains(claim.flags, "senior_approval")), so the two stay decoupled.
 */
const ruleActionSchema = new Schema(
  {
    type: { type: String, enum: RULE_ACTION_TYPES, required: true },
    flag: { type: String },
    priority: { type: String, enum: CLAIM_PRIORITIES },
    documentKey: { type: String },
    documentLabel: { type: String },
  },
  { _id: false },
);

const businessRuleSchema = new Schema(
  {
    organizationId: organizationField,
    name: { type: String, required: true, trim: true, maxlength: 120 },
    description: { type: String, trim: true, maxlength: 500 },
    enabled: { type: Boolean, required: true, default: true },
    /** Empty = applies to every product */
    productIds: [{ type: Schema.Types.ObjectId, ref: "Product" }],
    condition: { type: Schema.Types.Mixed, required: true },
    actions: { type: [ruleActionSchema], required: true },
    /** Lower runs first (affects only the order recorded in the audit trail) */
    order: { type: Number, required: true, default: 100 },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
    updatedBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: true, versionKey: false },
);

businessRuleSchema.plugin(tenantPlugin);
businessRuleSchema.index({ organizationId: 1, enabled: 1, order: 1 });

export type BusinessRuleDoc = InferSchemaType<typeof businessRuleSchema> & {
  _id: Types.ObjectId;
  condition: Expression;
};
export const BusinessRule = model("BusinessRule", businessRuleSchema);
