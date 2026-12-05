import { model, Schema, type InferSchemaType, type Types } from "mongoose";
import type { FormSchema } from "@claimhub/shared";
import { immutablePlugin } from "../../plugins/immutablePlugin";
import { organizationField, tenantPlugin } from "../../plugins/tenantPlugin";

export const FORM_STATUSES = ["active", "archived"] as const;

const draftSchema = new Schema(
  {
    schema: { type: Schema.Types.Mixed, required: true },
    // Optimistic concurrency: a save must name the revision it was based on
    revision: { type: Number, required: true, default: 1 },
    updatedAt: { type: Date, required: true, default: Date.now },
    updatedBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
  },
  { _id: false, minimize: false },
);

/**
 * A form is a container: one editable draft plus a pointer to its latest
 * published version. Builders only ever edit the draft.
 */
const formSchema = new Schema(
  {
    organizationId: organizationField,
    name: { type: String, required: true, trim: true, maxlength: 120 },
    description: { type: String, trim: true, maxlength: 1000 },
    status: { type: String, enum: FORM_STATUSES, default: "active", required: true },
    draft: { type: draftSchema, required: true },
    // The draft revision that became the latest version. Equal to draft.revision
    // means "no unpublished changes", which also blocks empty re-publishes.
    publishedRevision: { type: Number, required: true, default: 0 },
    latestVersion: { type: Number, required: true, default: 0 }, // 0 = never published
    latestVersionId: { type: Schema.Types.ObjectId, ref: "FormVersion", default: null },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: true, versionKey: false, minimize: false },
);

formSchema.plugin(tenantPlugin);
formSchema.index({ organizationId: 1, name: 1 });

export type FormDoc = InferSchemaType<typeof formSchema> & { draft: { schema: FormSchema } };
export const Form = model("Form", formSchema);

/**
 * A published, frozen snapshot of a form. Claims point at one of these, so it
 * is insert-only: the immutable plugin rejects every update and delete.
 */
const formVersionSchema = new Schema(
  {
    organizationId: organizationField,
    formId: { type: Schema.Types.ObjectId, ref: "Form", required: true, immutable: true },
    version: { type: Number, required: true, min: 1, immutable: true },
    schema: { type: Schema.Types.Mixed, required: true, immutable: true },
    changeNote: { type: String, trim: true, maxlength: 500 },
    publishedBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
    publishedAt: { type: Date, required: true, default: Date.now },
  },
  { versionKey: false, minimize: false },
);

formVersionSchema.plugin(tenantPlugin);
formVersionSchema.plugin(immutablePlugin, { modelName: "FormVersion" });
// Two admins publishing at the same moment cannot both create "version 3"
formVersionSchema.index({ formId: 1, version: 1 }, { unique: true });

// Omit the Mixed (any) field first, otherwise "any & FormSchema" collapses to any
export type FormVersionDoc = Omit<InferSchemaType<typeof formVersionSchema>, "schema"> & { _id: Types.ObjectId; schema: FormSchema };
export const FormVersion = model("FormVersion", formVersionSchema);
