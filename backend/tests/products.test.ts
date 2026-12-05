import { describe, expect, it } from "vitest";
import request from "supertest";
import { DEFAULT_ELIGIBILITY_RULES } from "@claimhub/shared";
import app from "../src/app";
import {
  bearer,
  claimFormSchema,
  createClaimableProduct,
  createProduct,
  createPublishedForm,
  createPublishedWorkflow,
  createTwoOrganizations,
} from "./helpers";

const newProduct = (overrides: Record<string, unknown> = {}) => ({
  name: "Standard Motor",
  code: "veh-std",
  insuranceType: "vehicle",
  coverage: { maxClaimAmount: 25000, deductible: 500 },
  ...overrides,
});

const op = (name: string, ...args: unknown[]) => ({ op: name, args });

describe("creating products", () => {
  it("creates a product with defaults and the default eligibility rules", async () => {
    const { a } = await createTwoOrganizations();

    const res = await request(app).post("/api/products").set("Authorization", bearer(a.org_admin)).send(newProduct());

    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({
      code: "VEH-STD",
      status: "active",
      formId: null,
      coverage: { currency: "USD", maxClaimAmount: 25000, deductible: 500, claimWindowDays: 30 },
    });
    expect(res.body.data.eligibilityRules.map((r: { key: string }) => r.key)).toEqual(
      DEFAULT_ELIGIBILITY_RULES.map((r) => r.key),
    );
  });

  it("keeps codes unique per organization only", async () => {
    const { a, b } = await createTwoOrganizations();

    await request(app).post("/api/products").set("Authorization", bearer(a.org_admin)).send(newProduct()).expect(201);
    const duplicate = await request(app).post("/api/products").set("Authorization", bearer(a.org_admin)).send(newProduct());
    const otherOrg = await request(app).post("/api/products").set("Authorization", bearer(b.org_admin)).send(newProduct());

    expect(duplicate.status).toBe(409);
    expect(otherOrg.status).toBe(201);
  });

  it("validates rule expressions against the claim context", async () => {
    const { a } = await createTwoOrganizations();
    const rule = (expression: unknown) =>
      request(app)
        .post("/api/products")
        .set("Authorization", bearer(a.org_admin))
        .send(newProduct({ eligibilityRules: [{ key: "r1", name: "Rule", expression, message: "No" }] }));

    const unknownOperator = await rule(op("eval", "1"));
    const unknownVariable = await rule(op(">", { var: "user.salary" }, 1));
    const valid = await rule(op(">", { var: "answers.vehicleAge" }, 2));

    expect(unknownOperator.status).toBe(400);
    expect(unknownOperator.body.error.details[0]).toMatchObject({ path: "eligibilityRules.0.expression", message: 'Unknown operator "eval"' });
    expect(unknownVariable.body.error.details[0].message).toBe('Unknown variable "user.salary"');
    expect(valid.status).toBe(201);
  });

  it("validates conditional required documents", async () => {
    const { a } = await createTwoOrganizations();

    const res = await request(app)
      .post("/api/products")
      .set("Authorization", bearer(a.org_admin))
      .send(
        newProduct({
          requiredDocuments: [
            { key: "photos", label: "Damage photos" },
            { key: "policeReport", label: "Police report", mandatory: false, requiredWhen: op("==", { var: "answers.incidentType" }, "theft") },
            { key: "photos", label: "Duplicate key" },
          ],
        }),
      );

    expect(res.status).toBe(400);
    expect(res.body.error.details[0].message).toBe("Document keys must be unique");
  });

  it("rejects a deductible at or above the claim limit", async () => {
    const { a } = await createTwoOrganizations();
    const res = await request(app)
      .post("/api/products")
      .set("Authorization", bearer(a.org_admin))
      .send(newProduct({ coverage: { maxClaimAmount: 1000, deductible: 1000 } }));
    expect(res.status).toBe(400);
  });
});

describe("linking a claim form", () => {
  it("requires a published form", async () => {
    const { a } = await createTwoOrganizations();
    const admin = bearer(a.org_admin);
    const draft = await request(app).post("/api/forms").set("Authorization", admin).send({ name: "Unpublished" });

    const res = await request(app)
      .post("/api/products")
      .set("Authorization", admin)
      .send(newProduct({ formId: draft.body.data.form._id, fieldMapping: { amount: "claimAmount", incidentDate: "incidentDate" } }));

    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("FORM_NOT_PUBLISHED");
  });

  it("checks the field mapping against the form's fields and types", async () => {
    const { a } = await createTwoOrganizations();
    const { formId } = await createPublishedForm(a.org_admin);

    const res = await request(app)
      .post("/api/products")
      .set("Authorization", bearer(a.org_admin))
      .send(newProduct({ formId, fieldMapping: { amount: "description", incidentDate: "nope" } }));

    expect(res.status).toBe(422);
    expect(res.body.error.details).toEqual([
      'The claim amount field "description" must be a number field, not textarea',
      'The incident date field "nope" does not exist in the form',
    ]);
  });

  it("refuses a form from another organization", async () => {
    const { a, b } = await createTwoOrganizations();
    const { formId } = await createPublishedForm(b.org_admin);

    const res = await request(app)
      .post("/api/products")
      .set("Authorization", bearer(a.org_admin))
      .send(newProduct({ formId, fieldMapping: { amount: "claimAmount", incidentDate: "incidentDate" } }));

    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("FORM_NOT_FOUND");
  });

  it("links on update and serves the latest version as the claim form", async () => {
    const { a } = await createTwoOrganizations();
    const product = await createProduct(a.org_admin);
    const { formId, versionId } = await createPublishedForm(a.org_admin);
    const { workflowId } = await createPublishedWorkflow(a.org_admin);

    await request(app)
      .patch(`/api/products/${product._id}`)
      .set("Authorization", bearer(a.org_admin))
      .send({ formId, workflowId, fieldMapping: { amount: "claimAmount", incidentDate: "incidentDate" } })
      .expect(200);

    const res = await request(app).get(`/api/products/${product._id}/claim-form`).set("Authorization", bearer(a.customer));

    expect(res.status).toBe(200);
    expect(res.body.data.formVersion).toMatchObject({ _id: versionId, version: 1, schema: claimFormSchema() });
  });
});

describe("updating products", () => {
  it("merges coverage changes instead of replacing them", async () => {
    const { a } = await createTwoOrganizations();
    const product = await createProduct(a.org_admin, { coverage: { maxClaimAmount: 10000, deductible: 250, claimWindowDays: 60 } });

    const res = await request(app)
      .patch(`/api/products/${product._id}`)
      .set("Authorization", bearer(a.org_admin))
      .send({ coverage: { maxClaimAmount: 15000 } });

    expect(res.status).toBe(200);
    expect(res.body.data.coverage).toMatchObject({ maxClaimAmount: 15000, deductible: 250, claimWindowDays: 60 });
  });

  it("does not reset omitted fields", async () => {
    const { a } = await createTwoOrganizations();
    const product = await createProduct(a.org_admin, { description: "Keep me" });

    const res = await request(app)
      .patch(`/api/products/${product._id}`)
      .set("Authorization", bearer(a.org_admin))
      .send({ name: "Renamed" });

    expect(res.body.data).toMatchObject({ name: "Renamed", description: "Keep me" });
    expect(res.body.data.eligibilityRules).toHaveLength(DEFAULT_ELIGIBILITY_RULES.length);
  });
});

describe("product visibility", () => {
  it("shows customers only active products that accept claims", async () => {
    const { a } = await createTwoOrganizations();
    const { product: claimable } = await createClaimableProduct(a.org_admin);
    await createProduct(a.org_admin, { name: "No form yet" });
    const archived = await createClaimableProduct(a.org_admin);
    await request(app)
      .patch(`/api/products/${archived.product._id}`)
      .set("Authorization", bearer(a.org_admin))
      .send({ status: "archived" })
      .expect(200);

    const customer = await request(app).get("/api/products").set("Authorization", bearer(a.customer));
    const admin = await request(app).get("/api/products").set("Authorization", bearer(a.org_admin));
    const hidden = await request(app).get(`/api/products/${archived.product._id}`).set("Authorization", bearer(a.customer));

    expect(customer.body.data.map((p: { _id: string }) => p._id)).toEqual([String(claimable._id)]);
    expect(admin.body.meta.total).toBe(3);
    expect(hidden.status).toBe(404);
  });

  it("filters and searches", async () => {
    const { a } = await createTwoOrganizations();
    await createProduct(a.org_admin, { name: "Home Shield", insuranceType: "property" });
    await createProduct(a.org_admin, { name: "Road Cover", insuranceType: "vehicle" });

    const res = await request(app)
      .get("/api/products")
      .query({ insuranceType: "property", search: "home" })
      .set("Authorization", bearer(a.org_admin));

    expect(res.body.data.map((p: { name: string }) => p.name)).toEqual(["Home Shield"]);
  });

  it("is isolated per organization and editable only by admins", async () => {
    const { a, b } = await createTwoOrganizations();
    const product = await createProduct(a.org_admin);

    const otherOrg = await request(app).get(`/api/products/${product._id}`).set("Authorization", bearer(b.org_admin));
    const officerEdit = await request(app)
      .patch(`/api/products/${product._id}`)
      .set("Authorization", bearer(a.claims_officer))
      .send({ name: "Nope" });
    const customerCreate = await request(app).post("/api/products").set("Authorization", bearer(a.customer)).send(newProduct());

    expect([otherOrg.status, officerEdit.status, customerCreate.status]).toEqual([404, 403, 403]);
  });
});
