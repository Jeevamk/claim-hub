import { model, Schema, type InferSchemaType } from "mongoose";
import { organizationField, tenantPlugin } from "../../plugins/tenantPlugin";

export const POLICY_STATUSES = ["active", "cancelled"] as const;

/**
 * A customer's cover under a product. Claims are filed against a policy, so
 * eligibility rules can check real facts: was the policy in force on the
 * incident date, is the amount within this customer's sum insured.
 * (Buying and underwriting policies is out of scope; admins issue them.)
 */
const policySchema = new Schema(
  {
    organizationId: organizationField,
    policyNumber: { type: String, required: true, immutable: true },
    productId: { type: Schema.Types.ObjectId, ref: "Product", required: true, immutable: true },
    customerId: { type: Schema.Types.ObjectId, ref: "User", required: true, immutable: true },
    // ISO calendar dates, the same format rules compare against
    startDate: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    endDate: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    sumInsured: { type: Number, required: true, min: 0 },
    status: { type: String, enum: POLICY_STATUSES, default: "active", required: true },
    // Optional facts about the insured item, readable by rules as policy details
    insuredItem: { type: String, trim: true, maxlength: 200 },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: true, versionKey: false },
);

policySchema.plugin(tenantPlugin);
policySchema.index({ organizationId: 1, policyNumber: 1 }, { unique: true });
policySchema.index({ organizationId: 1, customerId: 1 });

export type PolicyDoc = InferSchemaType<typeof policySchema>;
export const Policy = model("Policy", policySchema);
