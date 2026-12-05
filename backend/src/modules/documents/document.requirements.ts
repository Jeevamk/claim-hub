import type { ClientSession, Types } from "mongoose";
import {
  buildFieldIndex,
  evaluateExpression,
  isTruthy,
  type ClaimContext,
  type Expression,
  type FieldError,
  type FormSchema,
} from "@claimhub/shared";
import { ClaimDocument } from "./document.model";

export interface RequiredDocument {
  key: string;
  label: string;
}

/** As stored on claims (subdocument fields are optional in the model types) */
type StoredDocumentRef = { key?: string | null; label?: string | null };

interface ProductDocumentRule {
  key: string;
  label: string;
  mandatory: boolean;
  requiredWhen?: unknown;
}

/**
 * The product's documents that apply to THIS claim: mandatory ones plus
 * conditional ones whose requiredWhen holds (e.g. police report for theft).
 * The result is stored on the claim at submission, so later product changes
 * do not change what an existing claim needs.
 */
export const resolveRequiredDocuments = (rules: ProductDocumentRule[], context: ClaimContext): RequiredDocument[] =>
  rules
    .filter(
      (rule) =>
        rule.mandatory ||
        (rule.requiredWhen !== undefined &&
          rule.requiredWhen !== null &&
          isTruthy(evaluateExpression(rule.requiredWhen as Expression, context as unknown as Record<string, unknown>))),
    )
    .map(({ key, label }) => ({ key, label }));

/** Required documents with no upload yet (rejected uploads do not count). */
export const missingDocuments = async (claimId: Types.ObjectId, required: RequiredDocument[], session?: ClientSession) => {
  if (!required.length) return [];
  const uploaded = await ClaimDocument.distinct("documentKey", { claimId, status: { $ne: "rejected" } }).session(session ?? null);
  return required.filter((doc) => !uploaded.includes(doc.key));
};

/**
 * Facts workflows can route on: how many documents still need attention and
 * whether every required document has a verified upload. Required = the
 * product documents captured at submission + documents added by business rules.
 */
export const documentFacts = async (
  claim: { _id: Types.ObjectId; requiredDocuments?: StoredDocumentRef[]; extraDocuments?: StoredDocumentRef[] },
  session?: ClientSession,
) => {
  const requiredKeys = [
    ...new Set([...(claim.requiredDocuments ?? []), ...(claim.extraDocuments ?? [])].map((d) => d.key).filter(Boolean)),
  ] as string[];
  const documents = await ClaimDocument.find({ claimId: claim._id }).select("documentKey status").session(session ?? null).lean();

  const awaitingReview = documents.filter((d) => d.status === "pending").length;
  const notUploaded = requiredKeys.filter((key) => !documents.some((d) => d.documentKey === key && d.status !== "rejected")).length;
  const allVerified = requiredKeys.every((key) => documents.some((d) => d.documentKey === key && d.status === "verified"));

  return {
    documentsPending: awaitingReview + notUploaded,
    allDocumentsVerified: allVerified && awaitingReview === 0,
  };
};

/**
 * Form file fields hold document ids. On submission every id must be a
 * document uploaded to this same claim, so a claim cannot point at someone
 * else's file.
 */
export const checkFileAnswers = async (
  schema: FormSchema,
  answers: Record<string, unknown>,
  claimId: Types.ObjectId,
  session?: ClientSession,
): Promise<FieldError[]> => {
  const index = buildFieldIndex(schema);
  const references: Array<{ path: string; ids: string[] }> = [];

  for (const { field, groupKey } of index.fields.values()) {
    if (field.type !== "file") continue;
    if (groupKey === null) {
      if (Array.isArray(answers[field.key])) references.push({ path: field.key, ids: answers[field.key] as string[] });
    } else {
      const rows = Array.isArray(answers[groupKey]) ? (answers[groupKey] as Array<Record<string, unknown>>) : [];
      rows.forEach((row, i) => {
        if (Array.isArray(row[field.key])) references.push({ path: `${groupKey}[${i}].${field.key}`, ids: row[field.key] as string[] });
      });
    }
  }

  const allIds = [...new Set(references.flatMap((r) => r.ids))];
  if (!allIds.length) return [];

  const validIds = allIds.filter((id) => /^[a-f0-9]{24}$/.test(id));
  const found = await ClaimDocument.find({ _id: { $in: validIds }, claimId }).select("_id").session(session ?? null).lean();
  const owned = new Set(found.map((d) => String(d._id)));

  return references
    .filter((ref) => ref.ids.some((id) => !owned.has(id)))
    .map((ref) => ({ path: ref.path, code: "type" as const, message: "Contains a document that was not uploaded to this claim" }));
};
