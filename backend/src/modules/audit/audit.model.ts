import { model, Schema, type InferSchemaType } from "mongoose";
import { immutablePlugin } from "../../plugins/immutablePlugin";
import { organizationField, tenantPlugin } from "../../plugins/tenantPlugin";

/**
 * Append-only record of who did what. Written in the same transaction as the
 * change it describes, so there is never a change without its audit entry.
 */
const auditLogSchema = new Schema(
  {
    organizationId: organizationField,
    entityType: { type: String, required: true }, // "claim", "product", ...
    entityId: { type: Schema.Types.ObjectId, required: true },
    // e.g. claim.created, claim.submitted, claim.approved, claim.stage_changed, claim.answers_changed
    action: { type: String, required: true },
    actorId: { type: Schema.Types.ObjectId, ref: "User", default: null }, // null = system
    actorRole: { type: String, required: true },
    /** Field-level changes: [{ field, from, to }] */
    changes: [{ _id: false, field: String, from: Schema.Types.Mixed, to: Schema.Types.Mixed }],
    /** Action-specific details (stage names, reasons, rule names...) */
    details: { type: Schema.Types.Mixed },
    /** Internal entries (e.g. intermediate approvals) are hidden from customers */
    internal: { type: Boolean, required: true, default: false },
    at: { type: Date, required: true, default: Date.now },
  },
  { versionKey: false, minimize: false },
);

auditLogSchema.plugin(tenantPlugin);
auditLogSchema.plugin(immutablePlugin, { modelName: "AuditLog" });
auditLogSchema.index({ organizationId: 1, entityType: 1, entityId: 1, at: 1 });
auditLogSchema.index({ organizationId: 1, at: -1 });

export type AuditLogDoc = InferSchemaType<typeof auditLogSchema>;
export const AuditLog = model("AuditLog", auditLogSchema);
