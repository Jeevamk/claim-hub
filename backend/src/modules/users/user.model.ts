import { Document, model, Schema, type InferSchemaType } from "mongoose";
import { ROLES } from "../auth/permissions";
import { optionalOrganizationField, tenantPlugin } from "../../plugins/tenantPlugin";

const userSchema = new Schema(
  {
    // null only for Super Admins (see the role validator below)
    organizationId: optionalOrganizationField,
    name: { type: String, required: true, trim: true, maxlength: 120 },
    // Unique across the platform: login needs only email + password
    email: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 254 },
    passwordHash: { type: String, required: true, select: false },
    role: {
      type: String,
      enum: ROLES,
      required: true,
      validate: {
        // Super Admins live outside every organization; everyone else lives in exactly one.
        validator(this: unknown, role: string) {
          // Only checkable on documents. In update validators `this` is the Query;
          // updates cannot break the rule anyway (organizationId is immutable and
          // the users API never accepts the super_admin role).
          if (!(this instanceof Document)) return true;
          return (role === "super_admin") === (this.get("organizationId") == null);
        },
        message: "Super Admins have no organization; every other role requires one",
      },
    },
    // Users are deactivated, never deleted: audit logs and claims keep referencing them.
    isActive: { type: Boolean, default: true, required: true },
    lastLoginAt: { type: Date },
    // Sign-ins issued before this moment are rejected (set when the password changes)
    passwordChangedAt: { type: Date },
    // Forgot-password link: only a SHA-256 hash of the token is stored, so a database
    // leak does not hand out working links. A new request replaces the old one.
    passwordResetTokenHash: { type: String, select: false },
    passwordResetExpiresAt: { type: Date, select: false },
  },
  {
    timestamps: true,
    versionKey: false,
    toJSON: {
      transform(_doc, ret: Record<string, unknown>) {
        delete ret.passwordHash;
        delete ret.passwordResetTokenHash;
        delete ret.passwordResetExpiresAt;
        return ret;
      },
    },
  },
);

userSchema.plugin(tenantPlugin);
userSchema.index({ organizationId: 1, role: 1 });
userSchema.index({ passwordResetTokenHash: 1 }, { unique: true, sparse: true });

export type UserDoc = InferSchemaType<typeof userSchema>;

export const User = model("User", userSchema);
