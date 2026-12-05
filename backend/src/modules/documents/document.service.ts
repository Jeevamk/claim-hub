import { createHash, randomUUID } from "node:crypto";
import type { ClientSession, QueryFilter, Types } from "mongoose";
import { DOCUMENT_MIME_TYPES, type DocumentMimeType } from "@claimhub/shared";
import { fileStorage } from "../../storage/fileStorage";
import { AppError } from "../../utils/AppError";
import { recordAudit } from "../audit/audit.service";
import { auditActor, transaction, type ClaimActor } from "../claims/claim.helpers";
import { Claim, type ClaimDoc } from "../claims/claim.model";
import { notify } from "../notifications/notification.service";
import { Product } from "../products/product.model";
import { ClaimDocument } from "./document.model";
import { detectMimeType, sanitizeFileName } from "./fileType";

const MAX_DOCUMENTS_PER_CLAIM = 30;

/** Customers may add or remove files only while they can still change the claim. */
const CUSTOMER_EDITABLE = ["draft", "info_requested"];
/** Staff work on claims that are still being processed. */
const STAFF_ACTIVE = ["in_review", "info_requested"];

const TYPE_LABELS: Record<DocumentMimeType, string> = {
  "application/pdf": "PDF",
  "image/jpeg": "JPEG",
  "image/png": "PNG",
  "image/webp": "WebP",
};

/**
 * The claim, if this person may see it: the owner (drafts included) or staff
 * (submitted claims only). Document access always follows claim access.
 */
const loadVisibleClaim = async (claimId: Types.ObjectId | string, viewer: ClaimActor, session?: ClientSession) => {
  const filter: QueryFilter<ClaimDoc> = viewer.canReadAll
    ? { _id: claimId, status: { $ne: "draft" } }
    : { _id: claimId, customerId: viewer.userId };
  const claim = await Claim.findOne(filter).session(session ?? null);
  if (!claim) throw AppError.notFound("Claim not found");
  return claim;
};

const loadVisibleDocument = async (documentId: string, viewer: ClaimActor, session?: ClientSession) => {
  const document = await ClaimDocument.findById(documentId).session(session ?? null);
  if (!document) throw AppError.notFound("Document not found");
  const claim = await loadVisibleClaim(document.claimId, viewer, session);
  return { document, claim };
};

/** Customers never see internal staff notes. */
const forViewer = <T extends { comments?: Array<{ internal: boolean }> }>(document: T, viewer: ClaimActor): T =>
  viewer.canReadAll ? document : { ...document, comments: (document.comments ?? []).filter((c) => !c.internal) };

export interface UploadInput {
  buffer: Buffer;
  originalName: string;
  documentKey?: string;
  fieldKey?: string;
}

/**
 * Stores a document for a claim after checking who may upload, the real file
 * type (from its bytes), the types this document slot accepts and duplicates.
 * The file is written first; if the database write then fails, it is removed.
 */
export const uploadDocument = async (claimId: string, input: UploadInput, viewer: ClaimActor) => {
  const claim = await loadVisibleClaim(claimId, viewer);
  const allowedStatuses = viewer.canReadAll ? STAFF_ACTIVE : CUSTOMER_EDITABLE;
  if (!allowedStatuses.includes(claim.status)) {
    throw new AppError(
      409,
      "INVALID_STATE",
      viewer.canReadAll
        ? "Documents can only be added while the claim is being processed"
        : "Documents can be added while the claim is a draft or when more information is requested",
    );
  }

  const mimeType = detectMimeType(input.buffer);
  if (!mimeType) {
    throw new AppError(415, "UNSUPPORTED_FILE_TYPE", `Upload a ${DOCUMENT_MIME_TYPES.map((t) => TYPE_LABELS[t]).join(", ")} file`);
  }

  // A known document slot restricts the accepted types; anything else is "other"
  const documentKey = input.documentKey?.trim() || "other";
  if (documentKey !== "other") {
    const product = await Product.findById(claim.productId).select("requiredDocuments").lean();
    const productDoc = product?.requiredDocuments.find((d) => d.key === documentKey);
    const ruleDoc = claim.extraDocuments.find((d) => d.key === documentKey);
    if (!productDoc && !ruleDoc) throw new AppError(422, "UNKNOWN_DOCUMENT_KEY", `"${documentKey}" is not a document this claim asks for`);

    const accepted = (productDoc?.acceptedTypes ?? DOCUMENT_MIME_TYPES) as DocumentMimeType[];
    if (!accepted.includes(mimeType)) {
      throw new AppError(415, "UNSUPPORTED_FILE_TYPE", `This document must be ${accepted.map((t) => TYPE_LABELS[t]).join(" or ")}`);
    }
  }

  if ((await ClaimDocument.countDocuments({ claimId: claim._id })) >= MAX_DOCUMENTS_PER_CLAIM) {
    throw new AppError(422, "TOO_MANY_DOCUMENTS", `A claim can have at most ${MAX_DOCUMENTS_PER_CLAIM} documents`);
  }

  const checksum = createHash("sha256").update(input.buffer).digest("hex");
  if (await ClaimDocument.exists({ claimId: claim._id, checksum })) {
    throw new AppError(409, "DUPLICATE_DOCUMENT", "This file was already uploaded to the claim");
  }

  const storageKey = `${claim.organizationId}/${randomUUID()}`;
  await fileStorage.save(storageKey, input.buffer);

  try {
    return await transaction(async (session) => {
      const [document] = await ClaimDocument.create(
        [
          {
            claimId: claim._id,
            documentKey,
            fieldKey: input.fieldKey?.trim() || null,
            originalName: sanitizeFileName(input.originalName, mimeType),
            mimeType,
            size: input.buffer.length,
            checksum,
            storageKey,
            uploadedBy: viewer.userId,
          },
        ],
        { session },
      );
      await recordAudit(
        [
          {
            entityType: "claim",
            entityId: claim._id,
            action: "document.uploaded",
            actor: auditActor(viewer),
            details: { documentId: document._id, name: document.originalName, documentKey, size: document.size },
          },
        ],
        session,
      );
      const { storageKey: _hidden, ...safe } = document.toJSON();
      return safe;
    });
  } catch (error) {
    await fileStorage.remove(storageKey); // no orphan file if the database write failed
    throw error;
  }
};

export const listDocuments = async (claimId: string, viewer: ClaimActor) => {
  const claim = await loadVisibleClaim(claimId, viewer);
  const documents = await ClaimDocument.find({ claimId: claim._id })
    .populate([
      { path: "uploadedBy", select: "name role" },
      { path: "verifiedBy", select: "name" },
      { path: "comments.authorId", select: "name" },
    ])
    .sort({ createdAt: 1 })
    .lean();
  return documents.map((document) => forViewer(document, viewer));
};

/** Streams the file to someone allowed to see the claim. There are no public file URLs. */
export const openDocument = async (documentId: string, viewer: ClaimActor) => {
  const document = await ClaimDocument.findById(documentId).select("+storageKey").lean();
  if (!document) throw AppError.notFound("Document not found");
  await loadVisibleClaim(document.claimId, viewer);
  return { document, stream: fileStorage.read(document.storageKey) };
};

export const verifyDocument = async (
  documentId: string,
  input: { status: "verified" | "rejected"; reason?: string },
  viewer: ClaimActor,
) =>
  transaction(async (session) => {
    const { document, claim } = await loadVisibleDocument(documentId, viewer, session);
    if (!STAFF_ACTIVE.includes(claim.status)) {
      throw new AppError(409, "INVALID_STATE", "Documents can only be reviewed while the claim is being processed");
    }
    if (input.status === "rejected" && !input.reason?.trim()) {
      throw new AppError(400, "REASON_REQUIRED", "Explain why the document is rejected");
    }

    document.set({
      status: input.status,
      verifiedBy: viewer.userId,
      verifiedAt: new Date(),
      rejectionReason: input.status === "rejected" ? input.reason : undefined,
    });
    await document.save({ session });

    await recordAudit(
      [
        {
          entityType: "claim",
          entityId: claim._id,
          action: `document.${input.status}`,
          actor: auditActor(viewer),
          details: { documentId: document._id, name: document.originalName, reason: input.reason },
        },
      ],
      session,
    );
    if (input.status === "rejected") {
      await notify(
        [claim.customerId],
        {
          type: "document_rejected",
          title: `A document on claim ${claim.claimNumber} was rejected`,
          message: `${document.originalName}: ${input.reason}`,
          claimId: claim._id,
        },
        session,
      );
    }
    return document.toJSON();
  });

export const addComment = async (documentId: string, input: { text: string; internal?: boolean }, viewer: ClaimActor) =>
  transaction(async (session) => {
    const { document, claim } = await loadVisibleDocument(documentId, viewer, session);
    // Customers can comment, but only visibly; internal notes are a staff tool
    const internal = viewer.canReadAll ? input.internal ?? true : false;

    document.comments.push({ authorId: viewer.userId, authorRole: viewer.role, text: input.text, internal, at: new Date() });
    await document.save({ session });

    await recordAudit(
      [
        {
          entityType: "claim",
          entityId: claim._id,
          action: "document.commented",
          actor: auditActor(viewer),
          internal,
          details: { documentId: document._id, name: document.originalName },
        },
      ],
      session,
    );
    return forViewer(document.toJSON(), viewer);
  });

/** Customers can remove their own unreviewed uploads while they can still edit the claim. */
export const deleteDocument = async (documentId: string, viewer: ClaimActor) => {
  const storageKey = await transaction(async (session) => {
    const document = await ClaimDocument.findOne({ _id: documentId, uploadedBy: viewer.userId })
      .select("+storageKey")
      .session(session);
    if (!document) throw AppError.notFound("Document not found");

    const claim = await loadVisibleClaim(document.claimId, viewer, session);
    if (!CUSTOMER_EDITABLE.includes(claim.status) || document.status !== "pending") {
      throw new AppError(409, "INVALID_STATE", "This document can no longer be removed");
    }

    await ClaimDocument.deleteOne({ _id: document._id }).session(session);
    await recordAudit(
      [
        {
          entityType: "claim",
          entityId: claim._id,
          action: "document.deleted",
          actor: auditActor(viewer),
          details: { documentId: document._id, name: document.originalName },
        },
      ],
      session,
    );
    return document.storageKey;
  });
  // Delete the bytes only after the database change is committed
  await fileStorage.remove(storageKey);
};
