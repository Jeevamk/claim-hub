import type { ClaimPriority, Expression, FormSchema, InsuranceType, Role } from "@claimhub/shared";

export const CLAIM_STATUSES = ["draft", "in_review", "info_requested", "approved", "rejected"] as const;
export type ClaimStatus = (typeof CLAIM_STATUSES)[number];

interface Named {
  _id: string;
  name: string;
}

/** A row in claim lists (the API leaves out answers and workflow internals). */
export interface ClaimSummary {
  _id: string;
  claimNumber: string | null;
  status: ClaimStatus;
  priority: ClaimPriority;
  flags: string[];
  amount: number | null;
  currency: string;
  insuranceType: InsuranceType;
  incidentDate: string | null;
  submittedAt: string | null;
  decidedAt: string | null;
  dueAt: string | null;
  createdAt: string;
  updatedAt: string;
  currentStage: { key: string; name: string } | null;
  productId: Named & { code: string };
  customerId: Named & { email: string };
  assignedTo: Named | null;
}

/** A document a product asks for; `requiredWhen` makes it conditional (e.g. only for theft). */
export interface ProductDocument {
  key: string;
  label: string;
  description?: string;
  acceptedTypes: string[];
  mandatory: boolean;
  requiredWhen?: Expression;
}

export interface InfoRequest {
  _id: string;
  message: string;
  requestedAt: string;
  response?: string;
  respondedAt?: string;
}

export interface ClaimRecord extends Omit<ClaimSummary, "productId" | "assignedTo"> {
  answers: Record<string, unknown>;
  formVersion: number;
  workflowVersion: number | null;
  productId: Named & { code: string; insuranceType: InsuranceType; requiredDocuments?: ProductDocument[] };
  policyId: { _id: string; policyNumber: string; startDate: string; endDate: string; sumInsured: number; status: string };
  assignedTo: (Named & { role: Role }) | null;
  workflow: { escalated: boolean; approvals: Array<{ userId: string; at: string }> } | null;
  requiredDocuments: Array<{ key: string; label: string }>;
  extraDocuments: Array<{ key: string; label: string }>;
  infoRequests: InfoRequest[];
  eligibility: { passed: boolean; failures: Array<{ key: string; name: string; message: string }> } | null;
  decision: { outcome: "approved" | "rejected"; reason?: string } | null;
}

export interface HistoryEntry {
  _id: string;
  action: string;
  actorId: (Named & { role: Role }) | null;
  actorRole: string;
  at: string;
  internal: boolean;
  details?: Record<string, unknown>;
  changes?: Array<{ field: string; from: unknown; to: unknown }>;
}

export type ClaimAction = "approve" | "reject" | "request_info" | "escalate" | "assign" | "respond" | "edit" | "submit" | "delete";

export interface ClaimDetail {
  claim: ClaimRecord;
  formVersion: { version: number; schema: FormSchema } | null;
  workflow: { version: number; stages: Array<{ key: string; name: string; assigneeRoles: string[] }> } | null;
  actions: ClaimAction[];
  history: HistoryEntry[];
}

export interface ClaimDocument {
  _id: string;
  documentKey: string;
  /** Set when uploaded for a form file field */
  fieldKey: string | null;
  originalName: string;
  mimeType: string;
  size: number;
  status: "pending" | "verified" | "rejected";
  rejectionReason?: string;
  uploadedBy: (Named & { role: Role }) | null;
  verifiedBy: Named | null;
  verifiedAt: string | null;
  createdAt: string;
  comments: Array<{ _id: string; authorId: Named | null; authorRole: string; text: string; internal: boolean; at: string }>;
}
