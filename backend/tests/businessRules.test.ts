import { describe, expect, it } from "vitest";
import { as, createClaimableProduct, createPolicy, setupClaims, submitClaim, validAnswers } from "./helpers";

const op = (name: string, ...args: unknown[]) => ({ op: name, args });
const amountOver = (value: number) => op(">", { var: "claim.amount" }, value);

describe("business rules", () => {
  it("validates conditions and actions", async () => {
    const { a } = await setupClaims();

    const badVariable = await as(a.org_admin).post("/api/business-rules", {
      name: "Bad",
      condition: op(">", { var: "customer.age" }, 1),
      actions: [{ type: "add_flag", flag: "x_flag" }],
    });
    const badAction = await as(a.org_admin).post("/api/business-rules", {
      name: "Bad",
      condition: amountOver(1),
      actions: [{ type: "delete_claim" }],
    });

    expect(badVariable.status).toBe(400);
    expect(badVariable.body.error.details[0].message).toBe('Unknown variable "customer.age"');
    expect(badAction.status).toBe(400);
  });

  it("records flags, the highest priority and extra documents on submitted claims", async () => {
    const { a, policy } = await setupClaims();
    const admin = as(a.org_admin);
    await admin
      .post("/api/business-rules", { name: "Large", condition: amountOver(3000), actions: [{ type: "set_priority", priority: "high" }] })
      .expect(201);
    await admin
      .post("/api/business-rules", {
        name: "Very large",
        condition: amountOver(3500),
        actions: [
          { type: "set_priority", priority: "urgent" },
          { type: "add_flag", flag: "large_loss" },
          { type: "require_document", documentKey: "repairQuote", documentLabel: "Independent repair quote" },
        ],
      })
      .expect(201);
    await admin
      .post("/api/business-rules", { name: "Disabled", enabled: false, condition: amountOver(0), actions: [{ type: "add_flag", flag: "never" }] })
      .expect(201);

    const claim = await submitClaim(a.customer, policy._id, validAnswers({ claimAmount: 4000 }));

    expect(claim).toMatchObject({
      priority: "urgent",
      flags: ["large_loss"],
      extraDocuments: [{ key: "repairQuote", label: "Independent repair quote" }],
    });
    const history = (await as(a.claims_officer).get(`/api/claims/${claim._id}`)).body.data.history;
    expect(history.find((h: { action: string }) => h.action === "claim.rules_applied").details.rules.map((r: { name: string }) => r.name)).toEqual([
      "Large",
      "Very large",
    ]);
  });

  it("applies product-scoped rules only to those products", async () => {
    const { a, policy } = await setupClaims();
    const { product: otherProduct } = await createClaimableProduct(a.org_admin);
    await as(a.org_admin)
      .post("/api/business-rules", {
        name: "Other product only",
        productIds: [String(otherProduct._id)],
        condition: amountOver(0),
        actions: [{ type: "add_flag", flag: "scoped" }],
      })
      .expect(201);

    const unaffected = await submitClaim(a.customer, policy._id);
    const otherPolicy = await createPolicy(a.org_admin, a.customer, otherProduct._id);
    const affected = await submitClaim(a.customer, otherPolicy._id);

    expect(unaffected.flags).toEqual([]);
    expect(affected.flags).toEqual(["scoped"]);
  });

  it("is managed by organization admins only, per organization", async () => {
    const { a, b } = await setupClaims();
    const created = await as(a.org_admin).post("/api/business-rules", {
      name: "Mine",
      condition: amountOver(1),
      actions: [{ type: "add_flag", flag: "mine" }],
    });

    expect((await as(a.claims_officer).get("/api/business-rules")).status).toBe(403);
    expect((await as(b.org_admin).get(`/api/business-rules/${created.body.data._id}`)).status).toBe(404);
    expect((await as(b.org_admin).get("/api/business-rules")).body.data).toEqual([]);
    expect((await as(a.org_admin).delete(`/api/business-rules/${created.body.data._id}`)).status).toBe(204);
  });
});
