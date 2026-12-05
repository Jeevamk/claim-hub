import { model, Schema, type InferSchemaType, type Types } from "mongoose";
import { DOCUMENT_MIME_TYPES } from "@claimhub/shared";
import { organizationField, tenantPlugin } from "../../plugins/tenantPlugin";

export const DOCUMENT_STATUSES = ["pending", "verified", "rejected"] as const;
export type DocumentStatus = (typeof DOCUMENT_STATUSES)[number];

const commentSchema = new Schema(
  {
    authorId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    authorRole: { type: String, required: true },
    text: { type: String, required: true, maxlength: 2000 },
    /** Internal notes are visible to staff only */
    internal: { type: Boolean, required: true, default: false },
    at: { type: Date, required: true, default: Date.now },
  },
  { _id: true },
);

/** Metadata for an uploaded file. The bytes live in FileStorage under storageKey. */
const documentSchema = new Schema(
  {
    organizationId: organizationField,
    claimId: { type: Schema.Types.ObjectId, ref: "Claim", required: true, immutable: true },
    /** Which required document this satisfies (e.g. "policeReport"), or "other" */
    documentKey: { type: String, required: true, default: "other" },
    /** The form file field it was uploaded for, if any */
    fieldKey: { type: String, default: null },
    originalName: { type: String, required: true, maxlength: 200 },
    mimeType: { type: String, enum: DOCUMENT_MIME_TYPES, required: true, immutable: true },
    size: { type: Number, required: true, immutable: true },
    /** SHA-256 of the content: integrity checks and duplicate detection */
    checksum: { type: String, required: true, immutable: true },
    /** Server-generated; never exposed to clients */
    storageKey: { type: String, required: true, immutable: true, select: false },
    uploadedBy: { type: Schema.Types.ObjectId, ref: "User", required: true, immutable: true },
    status: { type: String, enum: DOCUMENT_STATUSES, required: true, default: "pending" },
    verifiedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    verifiedAt: { type: Date, default: null },
    rejectionReason: { type: String, maxlength: 1000 },
    comments: { type: [commentSchema], default: [] },
  },
  { timestamps: true, optimisticConcurrency: true },
);

documentSchema.plugin(tenantPlugin);
documentSchema.index({ organizationId: 1, claimId: 1, createdAt: 1 });
documentSchema.index({ organizationId: 1, claimId: 1, checksum: 1 });

export type ClaimDocumentDoc = InferSchemaType<typeof documentSchema> & { _id: Types.ObjectId };
export const ClaimDocument = model("ClaimDocument", documentSchema);
