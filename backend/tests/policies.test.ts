import { describe, expect, it } from "vitest";
import request from "supertest";
import app from "../src/app";
import { bearer, createClaimableProduct, createPolicy, createProduct, createTwoOrganizations, createUser } from "./helpers";

const newPolicy = (customerId: unknown, productId: unknown, overrides: Record<string, unknown> = {}) => ({
  customerId: String(customerId),
  productId: String(productId),
  startDate: "2026-01-01",
  endDate: "2026-12-31",
  sumInsured: 15000,
  ...overrides,
});

describe("issuing policies", () => {
  it("issues a policy with a sequential number per organization", async () => {
    const { a, b } = await createTwoOrganizations();
    const productA = await createProduct(a.org_admin);
    const productB = await createProduct(b.org_admin);
    const year = new Date().getUTCFullYear();

    const first = await request(app)
      .post("/api/policies")
      .set("Authorization", bearer(a.org_admin))
      .send(newPolicy(a.customer._id, productA._id));
    const second = await request(app)
      .post("/api/policies")
      .set("Authorization", bearer(a.org_admin))
      .send(newPolicy(a.customer._id, productA._id));
    const otherOrg = await request(app)
      .post("/api/policies")
      .set("Authorization", bearer(b.org_admin))
      .send(newPolicy(b.customer._id, productB._id));

    expect(first.status).toBe(201);
    expect(first.body.data.policyNumber).toBe(`POL-${year}-000001`);
    expect(second.body.data.policyNumber).toBe(`POL-${year}-000002`);
    expect(otherOrg.body.data.policyNumber).toBe(`POL-${year}-000001`);
  });

  it("only issues policies to active customers of the organization", async () => {
    const { a, b } = await createTwoOrganizations();
    const product = await createProduct(a.org_admin);
    const inactive = await createUser({ role: "customer", organizationId: a.org_admin.organizationId, isActive: false });

    for (const customerId of [a.reviewer._id, b.customer._id, inactive._id]) {
      const res = await request(app)
        .post("/api/policies")
        .set("Authorization", bearer(a.org_admin))
        .send(newPolicy(customerId, product._id));
      expect(res.status).toBe(422);
      expect(res.body.error.code).toBe("INVALID_CUSTOMER");
    }
  });

  it("refuses archived products and products of other organizations", async () => {
    const { a, b } = await createTwoOrganizations();
    const archived = await createProduct(a.org_admin, { status: "archived" });
    const foreign = await createProduct(b.org_admin);

    for (const productId of [archived._id, foreign._id]) {
      const res = await request(app)
        .post("/api/policies")
        .set("Authorization", bearer(a.org_admin))
        .send(newPolicy(a.customer._id, productId));
      expect(res.body.error.code).toBe("INVALID_PRODUCT");
    }
  });

  it("validates the policy period", async () => {
    const { a } = await createTwoOrganizations();
    const product = await createProduct(a.org_admin);

    const res = await request(app)
      .post("/api/policies")
      .set("Authorization", bearer(a.org_admin))
      .send(newPolicy(a.customer._id, product._id, { startDate: "2026-06-01", endDate: "2026-05-01" }));

    expect(res.status).toBe(400);
    expect(res.body.error.details[0].path).toBe("endDate");
  });

  it("is limited to organization admins", async () => {
    const { a } = await createTwoOrganizations();
    const product = await createProduct(a.org_admin);

    for (const user of [a.claims_officer, a.reviewer, a.customer]) {
      const res = await request(app)
        .post("/api/policies")
        .set("Authorization", bearer(user))
        .send(newPolicy(a.customer._id, product._id));
      expect(res.status).toBe(403);
    }
  });
});

describe("viewing policies", () => {
  it("shows customers only their own policies, even if they ask for others", async () => {
    const { a } = await createTwoOrganizations();
    const { product } = await createClaimableProduct(a.org_admin);
    const otherCustomer = await createUser({ role: "customer", organizationId: a.org_admin.organizationId });
    const mine = await createPolicy(a.org_admin, a.customer, product._id);
    const theirs = await createPolicy(a.org_admin, otherCustomer, product._id);

    const list = await request(app)
      .get("/api/policies")
      .query({ customerId: String(otherCustomer._id) })
      .set("Authorization", bearer(a.customer));
    const other = await request(app).get(`/api/policies/${theirs._id}`).set("Authorization", bearer(a.customer));

    expect(list.body.data.map((p: { _id: string }) => p._id)).toEqual([String(mine._id)]);
    expect(other.status).toBe(404);
  });

  it("shows staff every policy with product and customer details", async () => {
    const { a } = await createTwoOrganizations();
    const product = await createProduct(a.org_admin, { name: "Road Cover" });
    const policy = await createPolicy(a.org_admin, a.customer, product._id);

    const res = await request(app).get(`/api/policies/${policy._id}`).set("Authorization", bearer(a.claims_officer));

    expect(res.status).toBe(200);
    expect(res.body.data.productId.name).toBe("Road Cover");
    expect(res.body.data.customerId.email).toBe(a.customer.email);
  });

  it("is isolated per organization", async () => {
    const { a, b } = await createTwoOrganizations();
    const product = await createProduct(a.org_admin);
    const policy = await createPolicy(a.org_admin, a.customer, product._id);

    const res = await request(app).get(`/api/policies/${policy._id}`).set("Authorization", bearer(b.org_admin));
    expect(res.status).toBe(404);
  });
});

describe("changing policies", () => {
  it("cancels a policy and validates a new end date", async () => {
    const { a } = await createTwoOrganizations();
    const product = await createProduct(a.org_admin);
    const policy = await createPolicy(a.org_admin, a.customer, product._id);
    const admin = bearer(a.org_admin);

    const cancelled = await request(app).patch(`/api/policies/${policy._id}`).set("Authorization", admin).send({ status: "cancelled" });
    const badEnd = await request(app).patch(`/api/policies/${policy._id}`).set("Authorization", admin).send({ endDate: "2025-06-01" });

    expect(cancelled.body.data.status).toBe("cancelled");
    expect(badEnd.status).toBe(422);
  });
});
