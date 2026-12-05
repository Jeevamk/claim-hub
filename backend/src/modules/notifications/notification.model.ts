import { model, Schema, type InferSchemaType } from "mongoose";
import { organizationField, tenantPlugin } from "../../plugins/tenantPlugin";

export const NOTIFICATION_TYPES = [
  "claim_submitted",
  "claim_assigned",
  "claim_approved",
  "claim_rejected",
  "info_requested",
  "info_provided",
  "claim_escalated",
  "document_rejected",
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

/** In-app notifications. (Email/SMS delivery would plug in where these are created.) */
const notificationSchema = new Schema(
  {
    organizationId: organizationField,
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    type: { type: String, enum: NOTIFICATION_TYPES, required: true },
    title: { type: String, required: true, maxlength: 200 },
    message: { type: String, required: true, maxlength: 1000 },
    claimId: { type: Schema.Types.ObjectId, ref: "Claim" },
    readAt: { type: Date, default: null },
  },
  { timestamps: true, versionKey: false },
);

notificationSchema.plugin(tenantPlugin);
notificationSchema.index({ organizationId: 1, userId: 1, readAt: 1, createdAt: -1 });

export type NotificationDoc = InferSchemaType<typeof notificationSchema>;
export const Notification = model("Notification", notificationSchema);
