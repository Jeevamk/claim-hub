import { describe, expect, it } from "vitest";
import { as, createPolicy, createUser, daysFromToday, setupClaims, submitClaim, validAnswers } from "./helpers";

const year = new Date().getUTCFullYear();

describe("claim drafts", () => {
  it("starts a draft against the customer's own policy, pinned to the latest form version", async () => {
    const { a, policy } = await setupClaims();

    const res = await as(a.customer).post("/api/claims", { policyId: String(policy._id) });

    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ status: "draft", formVersion: 1, claimNumber: null, workflowVersionId: null });
  });

  it("refuses another customer's policy and staff accounts", async () => {
    const { a, product, policy } = await setupClaims();
    const other = await createUser({ role: "customer", organizationId: a.org_admin.organizationId });
    await createPolicy(a.org_admin, other, product._id);

    expect((await as(other).post("/api/claims", { policyId: String(policy._id) })).status).toBe(404);
    expect((await as(a.claims_officer).post("/api/claims", { policyId: String(policy._id) })).status).toBe(403);
  });

  it("saves partial answers, rejects wrong types and audits field changes", async () => {
    const { a, policy } = await setupClaims();
    const customer = as(a.customer);
    const draft = (await customer.post("/api/claims", { policyId: String(policy._id) })).body.data;

    const partial = await customer.patch(`/api/claims/${draft._id}/answers`, { answers: { claimAmount: 1500 } });
    const wrongType = await customer.patch(`/api/claims/${draft._id}/answers`, { answers: { claimAmount: "lots" } });
    await customer.patch(`/api/claims/${draft._id}/answers`, { answers: { claimAmount: 1800 } });

    expect(partial.status).toBe(200);
    expect(wrongType.status).toBe(422);
    expect(wrongType.body.error.details[0]).toMatchObject({ path: "claimAmount", code: "type" });

    const detail = await customer.get(`/api/claims/${draft._id}`);
    const changes = detail.body.data.history.filter((h: { action: string }) => h.action === "claim.answers_changed");
    expect(changes.map((h: { changes: unknown[] }) => h.changes)).toEqual([
      [{ field: "claimAmount", from: null, to: 1500 }],
      [{ field: "claimAmount", from: 1500, to: 1800 }],
    ]);
  });

  it("lets the customer delete a draft but not a submitted claim", async () => {
    const { a, policy } = await setupClaims();
    const draft = (await as(a.customer).post("/api/claims", { policyId: String(policy._id) })).body.data;
    const submitted = await submitClaim(a.customer, policy._id);

    expect((await as(a.customer).delete(`/api/claims/${draft._id}`)).status).toBe(204);
    expect((await as(a.customer).delete(`/api/claims/${submitted._id}`)).status).toBe(404);
  });
});

describe("submitting claims", () => {
  it("validates on the server even if the browser was bypassed", async () => {
    const { a, policy } = await setupClaims();
    const customer = as(a.customer);
    const draft = (await customer.post("/api/claims", { policyId: String(policy._id) })).body.data;
    await customer.patch(`/api/claims/${draft._id}/answers`, { answers: { description: "Only a description" } });

    const res = await customer.post(`/api/claims/${draft._id}/submit`);

    expect(res.status).toBe(422);
    expect(res.body.error.details.map((e: { path: string }) => e.path)).toEqual(["incidentDate", "claimAmount"]);
    expect((await customer.get(`/api/claims/${draft._id}`)).body.data.claim.status).toBe("draft");
  });

  it("starts the workflow, numbers the claim and notifies the customer and stage staff", async () => {
    const { a, policy } = await setupClaims();

    const claim = await submitClaim(a.customer, policy._id);

    expect(claim).toMatchObject({
      status: "in_review",
      claimNumber: `CLM-${year}-000001`,
      workflowVersion: 1,
      amount: 4000,
      currentStage: { key: "triage", name: "Officer review" },
      actionableRoles: ["claims_officer"],
      eligibility: { passed: true, failures: [] },
    });
    expect(claim.dueAt).toBeTruthy();

    const customerInbox = (await as(a.customer).get("/api/notifications")).body.data;
    const officerInbox = (await as(a.claims_officer).get("/api/notifications")).body.data;
    expect(customerInbox.map((n: { type: string }) => n.type)).toEqual(["claim_submitted"]);
    expect(officerInbox.map((n: { type: string }) => n.type)).toEqual(["claim_assigned"]);
  });

  it.each([
    ["before the policy started", { incidentDate: daysFromToday(-400) }, ["incidentInPolicyPeriod", "withinClaimWindow"]],
    ["outside the claim window", { incidentDate: daysFromToday(-45) }, ["withinClaimWindow"]],
    ["above the sum insured", { claimAmount: 25000 }, ["withinSumInsured", "withinProductLimit"]],
  ])("refuses claims %s with every failed eligibility rule", async (_label, overrides, keys) => {
    const { a, policy } = await setupClaims();
    const customer = as(a.customer);
    const draft = (await customer.post("/api/claims", { policyId: String(policy._id) })).body.data;
    await customer.patch(`/api/claims/${draft._id}/answers`, { answers: validAnswers(overrides) });

    const res = await customer.post(`/api/claims/${draft._id}/submit`);

    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("NOT_ELIGIBLE");
    expect(res.body.error.details.map((f: { key: string }) => f.key)).toEqual(keys);
  });
});

describe("claim visibility", () => {
  it("shows customers their own claims and staff only submitted claims", async () => {
    const { a, b, policy } = await setupClaims();
    const submitted = await submitClaim(a.customer, policy._id);
    const draft = (await as(a.customer).post("/api/claims", { policyId: String(policy._id) })).body.data;
    const other = await createUser({ role: "customer", organizationId: a.org_admin.organizationId });

    const customerList = await as(a.customer).get("/api/claims");
    const staffList = await as(a.claims_officer).get("/api/claims");

    expect(customerList.body.meta.total).toBe(2);
    expect(staffList.body.data.map((c: { _id: string }) => c._id)).toEqual([submitted._id]);
    expect((await as(a.claims_officer).get(`/api/claims/${draft._id}`)).status).toBe(404);
    expect((await as(other).get(`/api/claims/${submitted._id}`)).status).toBe(404);
    expect((await as(b.claims_officer).get(`/api/claims/${submitted._id}`)).status).toBe(404);
  });

  it("filters the staff work queue to claims their role can act on", async () => {
    const { a, policy } = await setupClaims();
    await submitClaim(a.customer, policy._id);

    const officerQueue = await as(a.claims_officer).get("/api/claims?queue=actionable");
    const reviewerQueue = await as(a.reviewer).get("/api/claims?queue=actionable");

    expect(officerQueue.body.meta.total).toBe(1);
    expect(reviewerQueue.body.meta.total).toBe(0);
  });

  it("lets staff search by claim number or customer name, with server-side paging", async () => {
    const { a, policy } = await setupClaims();
    const first = await submitClaim(a.customer, policy._id);
    await submitClaim(a.customer, policy._id);
    const officer = as(a.claims_officer);

    const byNumber = await officer.get(`/api/claims?search=${first.claimNumber}`);
    const byCustomer = await officer.get(`/api/claims?search=${encodeURIComponent(a.customer.name)}&limit=1&sort=-submittedAt`);

    expect(byNumber.body.data.map((c: { _id: string }) => c._id)).toEqual([first._id]);
    expect(byCustomer.body.meta).toMatchObject({ total: 2, limit: 1, totalPages: 2 });
  });

  it("hides internal timeline entries from customers", async () => {
    const { a, policy } = await setupClaims();
    const claim = await submitClaim(a.customer, policy._id);

    const staff = await as(a.claims_officer).get(`/api/claims/${claim._id}`);
    const customer = await as(a.customer).get(`/api/claims/${claim._id}`);
    const actions = (res: typeof staff) => res.body.data.history.map((h: { action: string }) => h.action);

    expect(actions(staff)).toContain("claim.stage_entered");
    expect(actions(customer)).not.toContain("claim.stage_entered");
    expect(staff.body.data.actions).toEqual(["assign", "approve", "reject", "request_info", "escalate"]);
    expect(customer.body.data.actions).toEqual([]);
  });
});
