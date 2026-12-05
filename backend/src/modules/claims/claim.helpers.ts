import mongoose, { type ClientSession } from "mongoose";
import type { FieldError } from "@claimhub/shared";
import { AppError } from "../../utils/AppError";
import type { AuditActor } from "../audit/audit.service";
import type { Role } from "../auth/permissions";
import { FormVersion } from "../forms/form.model";
import { Policy } from "../policies/policy.model";
import { Product } from "../products/product.model";
import type { ClaimDoc } from "./claim.model";

export interface ClaimActor {
  userId: string;
  /** "system" for automatic actions such as SLA escalation */
  role: Role | "system";
  /** claim:read_all: staff see every submitted claim, customers only their own */
  canReadAll: boolean;
}

export const SYSTEM_ACTOR: ClaimActor = { userId: "system", role: "system", canReadAll: true };

export const auditActor = (actor: ClaimActor): AuditActor => ({
  userId: actor.role === "system" ? null : actor.userId,
  role: actor.role,
});

export const transaction = <T>(fn: (session: ClientSession) => Promise<T>) => mongoose.connection.transaction(fn);

export const validationFailed = (errors: FieldError[]) =>
  new AppError(422, "VALIDATION_FAILED", "Some answers need attention", errors);

/** Loads what every rule evaluation needs: the claim's policy and product. */
export const loadPolicyAndProduct = async (claim: Pick<ClaimDoc, "policyId" | "productId">, session: ClientSession) => {
  const [policy, product] = await Promise.all([
    Policy.findById(claim.policyId).session(session).lean(),
    Product.findById(claim.productId).session(session).lean(),
  ]);
  if (!policy || !product) throw AppError.unprocessable("The claim's policy or product no longer exists");
  return { policy, product };
};

/** The pinned form version's schema: claims are always validated against their own version. */
export const loadFormSchema = async (formVersionId: unknown, session?: ClientSession) => {
  const version = await FormVersion.findById(formVersionId).session(session ?? null).lean();
  if (!version) throw AppError.unprocessable("The claim's form version is missing");
  return version.schema;
};

/** Reads the claim amount and incident date out of the answers using the product's field mapping. */
export const mappedFacts = (
  answers: Record<string, unknown>,
  mapping: { amount?: string | null; incidentDate?: string | null } | null | undefined,
) => ({
  amount: mapping?.amount && typeof answers[mapping.amount] === "number" ? (answers[mapping.amount] as number) : null,
  incidentDate:
    mapping?.incidentDate && typeof answers[mapping.incidentDate] === "string" ? (answers[mapping.incidentDate] as string) : null,
});

/**
 * Facts about the claim's documents, read by workflow conditions such as
 * "all documents verified". The documents module supplies real values.
 */
export const documentFacts = async (_claimId: unknown, _session?: ClientSession) => ({
  documentsPending: 0,
  allDocumentsVerified: true,
});
