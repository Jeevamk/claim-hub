import { describe, expect, it } from "vitest";
import { runInOrganization } from "../src/context/requestContext";
import { escalateOverdueClaims } from "../src/modules/claims/claim.actions";
import { Claim } from "../src/modules/claims/claim.model";
import { as, setupClaims, submitClaim, validAnswers } from "./helpers";

const HOUR = 3_600_000;

/** A business rule that sends claims over 5,000 to senior approval. */
const addSeniorApprovalRule = async (admin: Parameters<typeof as>[0]) => {
  const res = await as(admin).post("/api/business-rules", {
    name: "High value needs senior approval",
    condition: { op: ">", args: [{ var: "claim.amount" }, 5000] },
    actions: [{ type: "add_flag", flag: "senior_approval" }, { type: "set_priority", priority: "high" }],
  });
  expect(res.status).toBe(201);
};

const act = (user: Parameters<typeof as>[0], claimId: string, body: object) => as(user).post(`/api/claims/${claimId}/actions`, body);

describe("approving claims", () => {
  it("approves a normal claim in one step and tells the customer", async () => {
    const { a, policy } = await setupClaims();
    const claim = await submitClaim(a.customer, policy._id);

    const res = await act(a.claims_officer, claim._id, { type: "approve", note: "All in order" });

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ status: "approved", currentStage: null, actionableRoles: [], decision: { outcome: "approved" } });
    const inbox = (await as(a.customer).get("/api/notifications")).body.data;
    expect(inbox[0]).toMatchObject({ type: "claim_approved" });
  });

  it("routes flagged claims to senior approval needing two different reviewers", async () => {
    const { a, reviewer2, policy } = await setupClaims();
    await addSeniorApprovalRule(a.org_admin);
    const claim = await submitClaim(a.customer, policy._id, validAnswers({ claimAmount: 8000 }));
    expect(claim).toMatchObject({ flags: ["senior_approval"], priority: "high" });

    const triage = await act(a.claims_officer, claim._id, { type: "approve" });
    expect(triage.body.data).toMatchObject({ status: "in_review", currentStage: { key: "senior" }, actionableRoles: ["reviewer"] });

    const first = await act(a.reviewer, claim._id, { type: "approve" });
    expect(first.body.data).toMatchObject({ status: "in_review", currentStage: { key: "senior" } });

    const again = await act(a.reviewer, claim._id, { type: "approve" });
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe("ALREADY_APPROVED");

    const second = await act(reviewer2, claim._id, { type: "approve" });
    expect(second.body.data.status).toBe("approved");
  });
});

describe("unauthorized approval attempts", () => {
  it("is refused for customers, organization admins and roles not assigned to the stage", async () => {
    const { a, b, policy } = await setupClaims();
    const claim = await submitClaim(a.customer, policy._id);

    const customer = await act(a.customer, claim._id, { type: "approve" });
    const admin = await act(a.org_admin, claim._id, { type: "approve" });
    const wrongStage = await act(a.reviewer, claim._id, { type: "approve" });
    const otherOrg = await act(b.claims_officer, claim._id, { type: "approve" });

    expect([customer.status, admin.status, wrongStage.status, otherOrg.status]).toEqual([403, 403, 403, 404]);
    expect(wrongStage.body.error.code).toBe("NOT_ASSIGNED");

    const unchanged = await as(a.claims_officer).get(`/api/claims/${claim._id}`);
    expect(unchanged.body.data.claim.status).toBe("in_review");
  });

  it("cannot act on a claim that is already decided", async () => {
    const { a, policy } = await setupClaims();
    const claim = await submitClaim(a.customer, policy._id);
    await act(a.claims_officer, claim._id, { type: "approve" }).expect(200);

    const res = await act(a.claims_officer, claim._id, { type: "reject", reason: "Changed my mind" });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("INVALID_STATE");
  });

  it("never loses an approval when two reviewers approve at the same moment", async () => {
    const { a, reviewer2, policy } = await setupClaims();
    await addSeniorApprovalRule(a.org_admin);
    const claim = await submitClaim(a.customer, policy._id, validAnswers({ claimAmount: 8000 }));
    await act(a.claims_officer, claim._id, { type: "approve" }).expect(200);

    const results = await Promise.all([act(a.reviewer, claim._id, { type: "approve" }), act(reviewer2, claim._id, { type: "approve" })]);
    const succeeded = results.filter((r) => r.status === 200).length;

    // Each request either applied fully or was refused with a conflict; the state always matches
    for (const r of results) expect([200, 409]).toContain(r.status);
    const final = (await as(a.claims_officer).get(`/api/claims/${claim._id}`)).body.data.claim;
    expect(final.status).toBe(succeeded === 2 ? "approved" : "in_review");
  });
});

describe("rejecting claims", () => {
  it("requires a reason and notifies the customer", async () => {
    const { a, policy } = await setupClaims();
    const claim = await submitClaim(a.customer, policy._id);

    const noReason = await act(a.claims_officer, claim._id, { type: "reject" });
    expect(noReason.status).toBe(400);
    expect(noReason.body.error.code).toBe("REASON_REQUIRED");

    const rejected = await act(a.claims_officer, claim._id, { type: "reject", reason: "Damage predates the policy" });
    expect(rejected.body.data).toMatchObject({ status: "rejected", decision: { outcome: "rejected", reason: "Damage predates the policy" } });

    const inbox = (await as(a.customer).get("/api/notifications")).body.data;
    expect(inbox[0]).toMatchObject({ type: "claim_rejected", message: "Reason: Damage predates the policy" });
  });
});

describe("requesting more information", () => {
  it("pauses the claim until the customer responds, recording corrected answers", async () => {
    const { a, policy } = await setupClaims();
    const claim = await submitClaim(a.customer, policy._id);

    const requested = await act(a.claims_officer, claim._id, { type: "request_info", message: "Please confirm the repair cost" });
    expect(requested.body.data.status).toBe("info_requested");
    expect((await act(a.claims_officer, claim._id, { type: "approve" })).status).toBe(409);

    const respond = await as(a.customer).post(`/api/claims/${claim._id}/respond`, {
      message: "The final invoice was 4,200",
      answers: validAnswers({ claimAmount: 4200 }),
    });
    expect(respond.status).toBe(200);
    expect(respond.body.data).toMatchObject({ status: "in_review", amount: 4200 });
    expect(respond.body.data.infoRequests[0]).toMatchObject({ message: "Please confirm the repair cost", response: "The final invoice was 4,200" });

    const history = (await as(a.claims_officer).get(`/api/claims/${claim._id}`)).body.data.history;
    // The latest change entry is the correction made while answering (earlier ones are from the draft)
    const corrections = history.filter((h: { action: string }) => h.action === "claim.answers_changed");
    expect(corrections[corrections.length - 1].changes).toEqual([
      { field: "claimAmount", from: 4000, to: 4200 },
    ]);
    const officerInbox = (await as(a.claims_officer).get("/api/notifications")).body.data;
    expect(officerInbox[0]).toMatchObject({ type: "info_provided" });
  });

  it("validates corrected answers against the claim's form", async () => {
    const { a, policy } = await setupClaims();
    const claim = await submitClaim(a.customer, policy._id);
    await act(a.claims_officer, claim._id, { type: "request_info", message: "Details?" }).expect(200);

    const res = await as(a.customer).post(`/api/claims/${claim._id}/respond`, { message: "Here", answers: { claimAmount: -5 } });
    expect(res.status).toBe(422);
  });
});

describe("assignment", () => {
  it("assigns to someone who can act in the current stage", async () => {
    const { a, policy } = await setupClaims();
    const claim = await submitClaim(a.customer, policy._id);

    const wrongRole = await as(a.org_admin).post(`/api/claims/${claim._id}/assign`, { userId: String(a.reviewer._id) });
    const ok = await as(a.org_admin).post(`/api/claims/${claim._id}/assign`, { userId: String(a.claims_officer._id) });

    expect(wrongRole.status).toBe(422);
    expect(ok.status).toBe(200);
    const mine = await as(a.claims_officer).get("/api/claims?queue=assigned");
    expect(mine.body.meta.total).toBe(1);
  });

  it("lists only people who can act in the current stage, for anyone allowed to assign", async () => {
    const { a, policy } = await setupClaims();
    const claim = await submitClaim(a.customer, policy._id);

    const forOfficer = await as(a.claims_officer).get(`/api/claims/${claim._id}/assignees`);
    const forReviewer = await as(a.reviewer).get(`/api/claims/${claim._id}/assignees`);

    expect(forOfficer.status).toBe(200);
    expect(forOfficer.body.data.map((u: { _id: string; role: string }) => [u._id, u.role])).toEqual([[String(a.claims_officer._id), "claims_officer"]]);
    expect(forReviewer.status).toBe(403);
  });
});

describe("automatic escalation", () => {
  it("escalates overdue claims so more roles can act", async () => {
    const { a, policy } = await setupClaims();
    const claim = await submitClaim(a.customer, policy._id);

    expect(await escalateOverdueClaims(new Date(Date.now() + 10 * HOUR))).toBe(0);
    expect(await escalateOverdueClaims(new Date(Date.now() + 49 * HOUR))).toBe(1);

    const escalated = await runInOrganization(String(a.org_admin.organizationId), () => Claim.findById(claim._id).lean());
    expect(escalated).toMatchObject({ workflow: { escalated: true }, actionableRoles: ["claims_officer", "reviewer"] });

    const inbox = (await as(a.reviewer).get("/api/notifications")).body.data;
    expect(inbox[0]).toMatchObject({ type: "claim_escalated" });
    expect((await act(a.reviewer, claim._id, { type: "approve" })).body.data.status).toBe("approved");
  });
});
