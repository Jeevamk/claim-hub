import bcrypt from "bcryptjs";
import type { Types } from "mongoose";
import { runAsSystem, runInOrganization } from "../src/context/requestContext";
import type { Role } from "../src/modules/auth/permissions";
import { Organization } from "../src/modules/organizations/organization.model";
import { User } from "../src/modules/users/user.model";
import { signAccessToken } from "../src/utils/jwt";
import { addDays, toIsoDate, type FormSchema, type WorkflowDefinitionInput } from "@claimhub/shared";
import request from "supertest";
import app from "../src/app";
import * as formService from "../src/modules/forms/form.service";
import * as policyService from "../src/modules/policies/policy.service";
import * as productService from "../src/modules/products/product.service";
import * as workflowService from "../src/modules/workflows/workflow.service";
import type { CreateProductInput } from "../src/modules/products/product.validation";

export const PASSWORD = "Password123!";
const passwordHash = bcrypt.hashSync(PASSWORD, 4);

let counter = 0;
const next = () => ++counter;

export const createOrganization = async (overrides: { name?: string; status?: "active" | "suspended" } = {}) => {
  const n = next();
  return Organization.create({ name: overrides.name ?? `Org ${n}`, slug: `org-${n}`, status: overrides.status });
};

export const createUser = async (options: {
  role: Role;
  organizationId?: Types.ObjectId | string | null;
  isActive?: boolean;
  email?: string;
}) => {
  const n = next();
  const data = {
    name: `${options.role} ${n}`,
    email: options.email ?? `${options.role}-${n}@example.test`,
    passwordHash,
    role: options.role,
    isActive: options.isActive ?? true,
  };

  return options.organizationId
    ? runInOrganization(String(options.organizationId), () => User.create(data))
    : runAsSystem(() => User.create({ ...data, organizationId: null }));
};

export const bearer = (user: { _id: Types.ObjectId }) => `Bearer ${signAccessToken(String(user._id))}`;

/** One user per organization role, inside the given organization. */
export const createStaff = async (organizationId: Types.ObjectId) => ({
  org_admin: await createUser({ role: "org_admin", organizationId }),
  claims_officer: await createUser({ role: "claims_officer", organizationId }),
  reviewer: await createUser({ role: "reviewer", organizationId }),
  customer: await createUser({ role: "customer", organizationId }),
});

/** Two fully staffed organizations plus a platform Super Admin. */
export const createTwoOrganizations = async () => {
  const orgA = await createOrganization({ name: "Alpha Insurance" });
  const orgB = await createOrganization({ name: "Beta Assurance" });
  return {
    orgA,
    orgB,
    a: await createStaff(orgA._id),
    b: await createStaff(orgB._id),
    superAdmin: await createUser({ role: "super_admin" }),
  };
};

/* ---------------------------------------------------------------------- *
 * Product / form / policy factories (go through the real services)
 * ---------------------------------------------------------------------- */

export const claimFormSchema = (): FormSchema => ({
  sections: [
    {
      key: "incident",
      title: "Incident",
      fields: [
        { key: "incidentDate", label: "Incident date", type: "date", required: true },
        { key: "claimAmount", label: "Claim amount", type: "number", required: true, min: 0 },
        { key: "description", label: "Description", type: "textarea" },
      ],
    },
  ],
});

type Actor = { _id: Types.ObjectId; organizationId?: Types.ObjectId | null };
const inOrgOf = <T>(actor: Actor, fn: () => Promise<T>) => runInOrganization(String(actor.organizationId), fn);

/** Creates a form and publishes its first version. */
export const createPublishedForm = (admin: Actor, schema: FormSchema = claimFormSchema()) =>
  inOrgOf(admin, async () => {
    const { form } = await formService.createForm({ name: `Claim form ${next()}`, schema }, String(admin._id));
    const id = String((form as { _id: Types.ObjectId })._id);
    const version = await formService.publishForm(id, { revision: 1 }, String(admin._id));
    return { formId: id, versionId: String(version._id) };
  });

export const createProduct = (admin: Actor, overrides: Partial<CreateProductInput> = {}) =>
  inOrgOf(admin, () =>
    productService.createProduct(
      {
        name: `Product ${next()}`,
        code: `P-${next()}`,
        insuranceType: "vehicle",
        coverage: { maxClaimAmount: 10000 },
        ...overrides,
      },
      String(admin._id),
    ),
  );

/** Creates a workflow (the starter one unless given) and publishes version 1. */
export const createPublishedWorkflow = (admin: Actor, definition?: WorkflowDefinitionInput) =>
  inOrgOf(admin, async () => {
    const { workflow } = await workflowService.createWorkflow({ name: `Workflow ${next()}`, definition }, String(admin._id));
    const id = String((workflow as { _id: Types.ObjectId })._id);
    const version = await workflowService.publishWorkflow(id, { revision: 1 }, String(admin._id));
    return { workflowId: id, versionId: String(version._id) };
  });

/** An active product with a published claim form and a published workflow. */
export const createClaimableProduct = async (admin: Actor, definition?: WorkflowDefinitionInput) => {
  const { formId } = await createPublishedForm(admin);
  const { workflowId } = await createPublishedWorkflow(admin, definition);
  const product = await createProduct(admin, {
    formId,
    workflowId,
    fieldMapping: { amount: "claimAmount", incidentDate: "incidentDate" },
  });
  return { product, formId, workflowId };
};

export const createPolicy = (admin: Actor, customer: { _id: Types.ObjectId }, productId: Types.ObjectId | string) =>
  inOrgOf(admin, () =>
    policyService.createPolicy(
      {
        customerId: String(customer._id),
        productId: String(productId),
        // Relative to today so date-based eligibility rules keep passing whenever tests run
        startDate: daysFromToday(-180),
        endDate: daysFromToday(180),
        sumInsured: 20000,
      },
      String(admin._id),
    ),
  );

/* ---------------------------------------------------------------------- *
 * Claims
 * ---------------------------------------------------------------------- */

export const daysFromToday = (days: number) => addDays(toIsoDate(new Date()), days);

const op = (name: string, ...args: unknown[]) => ({ op: name, args }) as never;

/**
 * Officer triage; claims flagged "senior_approval" by a business rule go on
 * to a stage needing two different reviewers. Triage escalates to reviewers after 48h.
 */
export const STANDARD_WORKFLOW: WorkflowDefinitionInput = {
  entry: [{ to: "triage" }],
  stages: [
    {
      key: "triage",
      name: "Officer review",
      assigneeRoles: ["claims_officer"],
      onApprove: [
        { when: op("contains", { var: "claim.flags" }, "senior_approval"), to: "senior", label: "Needs senior approval" },
        { to: "approved" },
      ],
      slaHours: 24,
      escalation: { afterHours: 48, toRoles: ["reviewer"] },
    },
    { key: "senior", name: "Senior approval", assigneeRoles: ["reviewer"], requiredApprovals: 2, onApprove: [{ to: "approved" }] },
  ],
};

export const validAnswers = (overrides: Record<string, unknown> = {}) => ({
  incidentDate: daysFromToday(-5),
  claimAmount: 4000,
  description: "Rear-ended while waiting at a junction",
  ...overrides,
});

/** Two organizations, a claimable product in org A, and a policy for org A's customer. */
export const setupClaims = async (definition: WorkflowDefinitionInput = STANDARD_WORKFLOW) => {
  const orgs = await createTwoOrganizations();
  const reviewer2 = await createUser({ role: "reviewer", organizationId: orgs.orgA._id });
  const { product, formId, workflowId } = await createClaimableProduct(orgs.a.org_admin, definition);
  const policy = await createPolicy(orgs.a.org_admin, orgs.a.customer, product._id);
  return { ...orgs, reviewer2, product, formId, workflowId, policy };
};

type AnyUser = { _id: Types.ObjectId };

/** Small HTTP client acting as one user. */
export const as = (user: AnyUser) => ({
  get: (path: string) => request(app).get(path).set("Authorization", bearer(user)),
  post: (path: string, body?: object) => request(app).post(path).set("Authorization", bearer(user)).send(body),
  patch: (path: string, body?: object) => request(app).patch(path).set("Authorization", bearer(user)).send(body),
  put: (path: string, body?: object) => request(app).put(path).set("Authorization", bearer(user)).send(body),
  delete: (path: string) => request(app).delete(path).set("Authorization", bearer(user)),
});

/** Creates a draft, fills it in and submits it. Returns the submitted claim. */
export const submitClaim = async (customer: AnyUser, policyId: unknown, answers = validAnswers()) => {
  const draft = await as(customer).post("/api/claims", { policyId: String(policyId) });
  if (draft.status !== 201) throw new Error(`draft failed: ${JSON.stringify(draft.body)}`);
  const id = draft.body.data._id as string;
  const saved = await as(customer).patch(`/api/claims/${id}/answers`, { answers });
  if (saved.status !== 200) throw new Error(`answers failed: ${JSON.stringify(saved.body)}`);
  const submitted = await as(customer).post(`/api/claims/${id}/submit`);
  if (submitted.status !== 200) throw new Error(`submit failed: ${JSON.stringify(submitted.body)}`);
  return submitted.body.data as { _id: string; status: string; claimNumber: string; [key: string]: unknown };
};
