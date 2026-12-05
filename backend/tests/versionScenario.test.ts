import { describe, expect, it } from "vitest";
import type { FormSchema, WorkflowDefinitionInput } from "@claimhub/shared";
import { as, claimFormSchema, setupClaims, STANDARD_WORKFLOW, submitClaim, validAnswers } from "./helpers";

/**
 * The brief's key scenario: an administrator changes a published claim form
 * and approval workflow while several claims are being processed. Existing
 * claims keep their original versions; new claims use the latest ones.
 */

/** Form v2 adds a required field. */
const formV2 = (): FormSchema => {
  const schema = claimFormSchema();
  schema.sections[0].fields.push({ key: "witnessName", label: "Witness name", type: "text", required: true });
  return schema;
};

/** Workflow v2 adds an audit stage after officer review. */
const workflowV2: WorkflowDefinitionInput = {
  entry: [{ to: "triage" }],
  stages: [
    { ...STANDARD_WORKFLOW.stages[0], onApprove: [{ to: "audit" }] },
    { key: "audit", name: "Compliance audit", assigneeRoles: ["reviewer"], onApprove: [{ to: "approved" }] },
  ],
};

describe("changing published versions while claims are in progress", () => {
  it("keeps existing claims on their versions and moves new claims to the latest", async () => {
    const { a, policy, formId, workflowId } = await setupClaims();
    const admin = as(a.org_admin);
    const customer = as(a.customer);
    const officer = as(a.claims_officer);

    // Claim A: submitted under form v1 + workflow v1
    const claimA = await submitClaim(a.customer, policy._id);
    // Claim B: draft started under form v1, not yet submitted
    const claimB = (await customer.post("/api/claims", { policyId: String(policy._id) })).body.data;
    await customer.patch(`/api/claims/${claimB._id}/answers`, { answers: validAnswers() }).expect(200);

    // The admin publishes form v2 and workflow v2
    await admin.put(`/api/forms/${formId}/draft`, { schema: formV2(), revision: 1 }).expect(200);
    await admin.post(`/api/forms/${formId}/publish`, { revision: 2, changeNote: "Ask for a witness" }).expect(201);
    await admin.put(`/api/workflows/${workflowId}/draft`, { definition: workflowV2, revision: 1 }).expect(200);
    await admin.post(`/api/workflows/${workflowId}/publish`, { revision: 2, changeNote: "Add compliance audit" }).expect(201);

    // Claim A still follows workflow v1: one officer approval finishes it (v2 would require an audit stage)
    const approvedA = await officer.post(`/api/claims/${claimA._id}/actions`, { type: "approve" });
    expect(approvedA.body.data).toMatchObject({ status: "approved", formVersion: 1, workflowVersion: 1 });

    const detailA = (await officer.get(`/api/claims/${claimA._id}`)).body.data;
    expect(detailA.formVersion.version).toBe(1);
    expect(detailA.formVersion.schema).toEqual(claimFormSchema()); // no witness field
    expect(detailA.workflow.stages.map((s: { key: string }) => s.key)).toEqual(["triage", "senior"]);

    // Claim B keeps its pinned form v1 (no witness needed) and, being submitted now, follows workflow v2
    const submittedB = await customer.post(`/api/claims/${claimB._id}/submit`);
    expect(submittedB.status).toBe(200);
    expect(submittedB.body.data).toMatchObject({ formVersion: 1, workflowVersion: 2 });
    const afterTriageB = await officer.post(`/api/claims/${claimB._id}/actions`, { type: "approve" });
    expect(afterTriageB.body.data).toMatchObject({ status: "in_review", currentStage: { key: "audit" } });

    // Claim C, started after the change, uses form v2: the new required field is enforced
    const claimC = (await customer.post("/api/claims", { policyId: String(policy._id) })).body.data;
    expect(claimC.formVersion).toBe(2);
    await customer.patch(`/api/claims/${claimC._id}/answers`, { answers: validAnswers() }).expect(200);

    const missingWitness = await customer.post(`/api/claims/${claimC._id}/submit`);
    expect(missingWitness.status).toBe(422);
    expect(missingWitness.body.error.details).toEqual([
      { path: "witnessName", code: "required", message: "Witness name is required" },
    ]);

    await customer.patch(`/api/claims/${claimC._id}/answers`, { answers: validAnswers({ witnessName: "Sam Lee" }) }).expect(200);
    const submittedC = await customer.post(`/api/claims/${claimC._id}/submit`);
    expect(submittedC.body.data).toMatchObject({ formVersion: 2, workflowVersion: 2, answers: { witnessName: "Sam Lee" } });
  });
});
