import { describe, expect, it } from "vitest";
import request from "supertest";
import type { FormSchema, WorkflowDefinitionInput } from "@claimhub/shared";
import app from "../src/app";
import {
  as,
  bearer,
  claimFormSchema,
  createPolicy,
  createProduct,
  createPublishedForm,
  createPublishedWorkflow,
  createUser,
  setupClaims,
  STANDARD_WORKFLOW,
  validAnswers,
} from "./helpers";

type User = Parameters<typeof as>[0];

let counter = 0;
/** Small files with real signatures; each call returns different bytes (avoids duplicate detection). */
const files = {
  png: () => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from(`png-${++counter}`.padEnd(64))]),
  pdf: () => Buffer.from(`%PDF-1.7\n${++counter}`.padEnd(64)),
  exe: () => Buffer.from(`MZ\x90\x00 windows executable ${++counter}`.padEnd(64)),
};

const upload = (user: User, claimId: string, file: Buffer, name: string, documentKey?: string) => {
  const req = request(app).post(`/api/claims/${claimId}/documents`).set("Authorization", bearer(user));
  if (documentKey) req.field("documentKey", documentKey);
  return req.attach("file", file, name);
};

const op = (name: string, ...args: unknown[]) => ({ op: name, args });

/** Claims for a product that requires damage photos, plus a police report above 3,000. */
const setupWithDocuments = async (workflow: WorkflowDefinitionInput = STANDARD_WORKFLOW) => {
  const setup = await setupClaims(workflow);
  await as(setup.a.org_admin)
    .patch(`/api/products/${setup.product._id}`, {
      requiredDocuments: [
        { key: "photos", label: "Damage photos", acceptedTypes: ["image/jpeg", "image/png"] },
        { key: "policeReport", label: "Police report", mandatory: false, requiredWhen: op(">", { var: "claim.amount" }, 3000) },
      ],
    })
    .expect(200);

  const draft = async (answers = validAnswers()) => {
    const claim = (await as(setup.a.customer).post("/api/claims", { policyId: String(setup.policy._id) })).body.data;
    await as(setup.a.customer).patch(`/api/claims/${claim._id}/answers`, { answers }).expect(200);
    return claim._id as string;
  };
  return { ...setup, draft };
};

describe("uploading documents", () => {
  it("stores a valid file and never exposes where it is stored", async () => {
    const { a, draft } = await setupWithDocuments();
    const claimId = await draft();

    const res = await upload(a.customer, claimId, files.png(), "../../etc/front bumper.png", "photos");

    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ documentKey: "photos", mimeType: "image/png", status: "pending", originalName: "front bumper.png" });
    expect(res.body.data.storageKey).toBeUndefined();
    expect(res.body.data.checksum).toMatch(/^[a-f0-9]{64}$/);
  });

  it("detects the real type from the file content, not the name", async () => {
    const { a, draft } = await setupWithDocuments();
    const claimId = await draft();

    const disguised = await upload(a.customer, claimId, files.exe(), "invoice.pdf");
    const wrongSlot = await upload(a.customer, claimId, files.pdf(), "photo.pdf", "photos");
    const unknownSlot = await upload(a.customer, claimId, files.pdf(), "x.pdf", "passport");

    expect(disguised.status).toBe(415);
    expect(wrongSlot.status).toBe(415);
    expect(wrongSlot.body.error.message).toBe("This document must be JPEG or PNG");
    expect(unknownSlot.status).toBe(422);
  });

  it("rejects oversized files, duplicates and anonymous uploads", async () => {
    const { a, draft } = await setupWithDocuments();
    const claimId = await draft();
    const big = Buffer.concat([Buffer.from("%PDF-1.7\n"), Buffer.alloc(1024 * 1024 + 1)]);
    const same = files.pdf();

    expect((await upload(a.customer, claimId, big, "big.pdf")).body.error.code).toBe("FILE_TOO_LARGE");
    await upload(a.customer, claimId, same, "a.pdf").expect(201);
    expect((await upload(a.customer, claimId, same, "b.pdf")).body.error.code).toBe("DUPLICATE_DOCUMENT");
    expect((await request(app).post(`/api/claims/${claimId}/documents`).attach("file", files.pdf(), "x.pdf")).status).toBe(401);
  });

  it("only lets the owner upload, and only while the claim can be changed", async () => {
    const { a, b, draft } = await setupWithDocuments();
    const claimId = await draft();
    const otherCustomer = await createUser({ role: "customer", organizationId: a.org_admin.organizationId });

    expect((await upload(otherCustomer, claimId, files.pdf(), "x.pdf")).status).toBe(404);
    expect((await upload(b.customer, claimId, files.pdf(), "x.pdf")).status).toBe(404);
    expect((await upload(a.reviewer, claimId, files.pdf(), "x.pdf")).status).toBe(403); // reviewers cannot upload
  });
});

describe("required documents at submission", () => {
  it("blocks submission until required and conditionally required documents are uploaded", async () => {
    const { a, draft } = await setupWithDocuments();
    const claimId = await draft(validAnswers({ claimAmount: 4000 })); // > 3,000: police report required

    const missing = await as(a.customer).post(`/api/claims/${claimId}/submit`);
    expect(missing.status).toBe(422);
    expect(missing.body.error).toMatchObject({
      code: "MISSING_DOCUMENTS",
      details: [
        { key: "photos", label: "Damage photos" },
        { key: "policeReport", label: "Police report" },
      ],
    });

    await upload(a.customer, claimId, files.png(), "photo.png", "photos").expect(201);
    await upload(a.customer, claimId, files.pdf(), "report.pdf", "policeReport").expect(201);

    const submitted = await as(a.customer).post(`/api/claims/${claimId}/submit`);
    expect(submitted.status).toBe(200);
    expect(submitted.body.data.requiredDocuments.map((d: { key: string }) => d.key)).toEqual(["photos", "policeReport"]);
  });

  it("does not require the conditional document when its condition is false", async () => {
    const { a, draft } = await setupWithDocuments();
    const claimId = await draft(validAnswers({ claimAmount: 1000 }));
    await upload(a.customer, claimId, files.png(), "photo.png", "photos").expect(201);

    expect((await as(a.customer).post(`/api/claims/${claimId}/submit`)).status).toBe(200);
  });

  it("refuses form file answers that point at another claim's document", async () => {
    const { a } = await setupClaims();
    const schema: FormSchema = claimFormSchema();
    schema.sections[0].fields.push({ key: "receipt", label: "Receipt", type: "file", maxFiles: 2 });
    const { formId } = await createPublishedForm(a.org_admin, schema);
    const { workflowId } = await createPublishedWorkflow(a.org_admin);
    const product = await createProduct(a.org_admin, {
      formId,
      workflowId,
      fieldMapping: { amount: "claimAmount", incidentDate: "incidentDate" },
    });
    const policy = await createPolicy(a.org_admin, a.customer, product._id);
    const customer = as(a.customer);

    const other = (await customer.post("/api/claims", { policyId: String(policy._id) })).body.data._id;
    const foreignDoc = (await upload(a.customer, other, files.pdf(), "r.pdf")).body.data._id;
    const claimId = (await customer.post("/api/claims", { policyId: String(policy._id) })).body.data._id;
    await customer.patch(`/api/claims/${claimId}/answers`, { answers: validAnswers({ receipt: [foreignDoc] }) }).expect(200);

    const res = await customer.post(`/api/claims/${claimId}/submit`);
    expect(res.status).toBe(422);
    expect(res.body.error.details[0]).toMatchObject({ path: "receipt" });
  });
});

describe("downloading documents", () => {
  it("streams the file with safe headers to people who can see the claim", async () => {
    const { a, b, draft } = await setupWithDocuments();
    const claimId = await draft(validAnswers({ claimAmount: 1000 }));
    const bytes = files.png();
    const doc = (await upload(a.customer, claimId, bytes, "dent.png", "photos")).body.data;

    const owner = await as(a.customer).get(`/api/documents/${doc._id}/download`).buffer(true);
    expect(owner.status).toBe(200);
    expect(owner.headers["content-type"]).toBe("image/png");
    expect(owner.headers["content-disposition"]).toContain('attachment; filename="dent.png"');
    expect(Buffer.from(owner.body).equals(bytes)).toBe(true);

    // Staff cannot see drafts; after submission they can
    expect((await as(a.claims_officer).get(`/api/documents/${doc._id}/download`)).status).toBe(404);
    await as(a.customer).post(`/api/claims/${claimId}/submit`).expect(200);
    expect((await as(a.claims_officer).get(`/api/documents/${doc._id}/download`)).status).toBe(200);
    expect((await as(b.claims_officer).get(`/api/documents/${doc._id}/download`)).status).toBe(404);
  });
});

describe("reviewing documents", () => {
  const submittedWithPhoto = async (workflow?: WorkflowDefinitionInput) => {
    const setup = await setupWithDocuments(workflow);
    const claimId = await setup.draft(validAnswers({ claimAmount: 1000 }));
    const doc = (await upload(setup.a.customer, claimId, files.png(), "photo.png", "photos")).body.data;
    await as(setup.a.customer).post(`/api/claims/${claimId}/submit`).expect(200);
    return { ...setup, claimId, docId: doc._id as string };
  };

  it("verifies and rejects documents, notifying the customer of rejections", async () => {
    const { a, docId } = await submittedWithPhoto();
    const officer = as(a.claims_officer);

    expect((await officer.patch(`/api/documents/${docId}/verification`, { status: "rejected" })).body.error.code).toBe("REASON_REQUIRED");
    const rejected = await officer.patch(`/api/documents/${docId}/verification`, { status: "rejected", reason: "Photo is blurry" });
    expect(rejected.body.data).toMatchObject({ status: "rejected", rejectionReason: "Photo is blurry" });

    const inbox = (await as(a.customer).get("/api/notifications")).body.data;
    expect(inbox[0]).toMatchObject({ type: "document_rejected", message: "photo.png: Photo is blurry" });

    expect((await as(a.customer).patch(`/api/documents/${docId}/verification`, { status: "verified" })).status).toBe(403);
  });

  it("keeps internal comments from customers", async () => {
    const { a, claimId, docId } = await submittedWithPhoto();

    await as(a.claims_officer).post(`/api/documents/${docId}/comments`, { text: "Looks staged, check metadata" }).expect(201);
    await as(a.claims_officer).post(`/api/documents/${docId}/comments`, { text: "Please upload a clearer photo", internal: false }).expect(201);
    await as(a.customer).post(`/api/documents/${docId}/comments`, { text: "Uploading a new one now", internal: true }).expect(201);

    const staffView = (await as(a.claims_officer).get(`/api/claims/${claimId}/documents`)).body.data[0].comments;
    const customerView = (await as(a.customer).get(`/api/claims/${claimId}/documents`)).body.data[0].comments;

    expect(staffView.map((c: { text: string }) => c.text)).toHaveLength(3);
    expect(customerView.map((c: { text: string }) => c.text)).toEqual(["Please upload a clearer photo", "Uploading a new one now"]);
  });

  it("lets workflows require verified documents before approval", async () => {
    const workflow: WorkflowDefinitionInput = {
      entry: [{ to: "review" }],
      stages: [
        {
          key: "review",
          name: "Document review",
          assigneeRoles: ["claims_officer"],
          approveWhen: { condition: op("==", { var: "claim.allDocumentsVerified" }, true), message: "Verify every document first" },
          onApprove: [{ to: "approved" }],
        },
      ],
    };
    const { a, claimId, docId } = await submittedWithPhoto(workflow);
    const officer = as(a.claims_officer);

    const early = await officer.post(`/api/claims/${claimId}/actions`, { type: "approve" });
    expect(early.status).toBe(422);
    expect(early.body.error).toMatchObject({ code: "CONDITION_FAILED", message: "Verify every document first" });

    await officer.patch(`/api/documents/${docId}/verification`, { status: "verified" }).expect(200);
    expect((await officer.post(`/api/claims/${claimId}/actions`, { type: "approve" })).body.data.status).toBe("approved");
  });
});

describe("removing documents", () => {
  it("lets customers remove pending uploads from drafts only", async () => {
    const { a, draft } = await setupWithDocuments();
    const claimId = await draft(validAnswers({ claimAmount: 1000 }));
    const extra = (await upload(a.customer, claimId, files.pdf(), "extra.pdf")).body.data;
    const photo = (await upload(a.customer, claimId, files.png(), "photo.png", "photos")).body.data;

    expect((await as(a.customer).delete(`/api/documents/${extra._id}`)).status).toBe(204);
    expect((await as(a.customer).get(`/api/documents/${extra._id}/download`)).status).toBe(404);

    await as(a.customer).post(`/api/claims/${claimId}/submit`).expect(200);
    expect((await as(a.customer).delete(`/api/documents/${photo._id}`)).status).toBe(409);
  });
});
