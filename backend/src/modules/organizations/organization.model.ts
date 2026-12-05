import { model, Schema, type InferSchemaType } from "mongoose";

export const ORGANIZATION_STATUSES = ["active", "suspended"] as const;

const organizationSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    // Public identifier, e.g. used by customers to register with an insurer
    slug: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      match: /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
      maxlength: 60,
    },
    contactEmail: { type: String, trim: true, lowercase: true, maxlength: 254 },
    status: { type: String, enum: ORGANIZATION_STATUSES, default: "active", required: true },
  },
  { timestamps: true, versionKey: false },
);

export type OrganizationDoc = InferSchemaType<typeof organizationSchema>;

// The Organization collection IS the tenant list, so it is not tenant-scoped.
// Access is restricted at the route level (organization:manage).
export const Organization = model("Organization", organizationSchema);
