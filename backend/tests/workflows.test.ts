import { describe, expect, it } from "vitest";
import request from "supertest";
import type { WorkflowDefinitionInput } from "@claimhub/shared";
import app from "../src/app";
import { runInOrganization } from "../src/context/requestContext";
import { WorkflowVersion } from "../src/modules/workflows/workflow.model";
import { ImmutableRecordError } from "../src/plugins/immutablePlugin";
import { bearer, createClaimableProduct, createProduct, createPublishedWorkflow, createTwoOrganizations } from "./helpers";

const op = (name: string, ...args: unknown[]) => ({ op: name, args });

const twoStage: WorkflowDefinitionInput = {
  entry: [{ to: "triage" }],
  stages: [
    {
      key: "triage",
      name: "Officer review",
      assigneeRoles: ["claims_officer"],
      onApprove: [
        { when: op(">", { var: "claim.amount" }, 50000), to: "senior", label: "High value" },
        { to: "approved" },
      ],
    },
    { key: "senior", name: "Senior approval", assigneeRoles: ["reviewer"], requiredApprovals: 2, onApprove: [{ to: "approved" }] },
  ],
};

const looping: WorkflowDefinitionInput = {
  entry: [{ to: "a" }],
  stages: [
    { key: "a", name: "A", assigneeRoles: ["claims_officer"], onApprove: [{ to: "b" }] },
    { key: "b", name: "B", assigneeRoles: ["reviewer"], onApprove: [{ when: op(">", { var: "claim.amount" }, 1), to: "a" }, { to: "approved" }] },
  ],
};

const setup = async () => {
  const orgs = await createTwoOrganizations();
  const admin = bearer(orgs.a.org_admin);

  const create = async (definition?: WorkflowDefinitionInput) => {
    const res = await request(app).post("/api/workflows").set("Authorization", admin).send({ name: "Motor approvals", definition });
    expect(res.status).toBe(201);
    return res.body.data.workflow as { _id: string };
  };
  const saveDraft = (id: string, definition: unknown, revision: number) =>
    request(app).put(`/api/workflows/${id}/draft`).set("Authorization", admin).send({ definition, revision });
  const publish = (id: string, revision: number) =>
    request(app).post(`/api/workflows/${id}/publish`).set("Authorization", admin).send({ revision });

  return { ...orgs, admin, create, saveDraft, publish };
};

describe("workflow drafts and versions", () => {
  it("starts from a valid one-stage workflow", async () => {
    const { admin } = await setup();
    const res = await request(app).post("/api/workflows").set("Authorization", admin).send({ name: "Simple" });

    expect(res.status).toBe(201);
    expect(res.body.data.issues).toEqual([]);
    expect(res.body.data.workflow.draft.definition.stages[0]).toMatchObject({ key: "review", requiredApprovals: 1 });
  });

  it("saves a looping draft with issues but refuses to publish it", async () => {
    const { create, saveDraft, publish } = await setup();
    const workflow = await create();

    const saved = await saveDraft(workflow._id, looping, 1);
    expect(saved.status).toBe(200);
    expect(saved.body.data.issues[0]).toMatchObject({ code: "CIRCULAR_ROUTE", message: "Approval routes loop: a → b → a" });

    const published = await publish(workflow._id, 2);
    expect(published.status).toBe(422);
    expect(published.body.error.code).toBe("WORKFLOW_INVALID");
  });

  it("rejects a malformed definition outright", async () => {
    const { create, saveDraft } = await setup();
    const workflow = await create();

    const res = await saveDraft(workflow._id, { stages: "nope" }, 1);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("INVALID_WORKFLOW_DEFINITION");
  });

  it("keeps version 1 intact after publishing version 2", async () => {
    const { admin, create, saveDraft, publish } = await setup();
    const workflow = await create();
    await publish(workflow._id, 1).expect(201);
    await saveDraft(workflow._id, twoStage, 1).expect(200);
    await publish(workflow._id, 2).expect(201);

    const v1 = await request(app).get(`/api/workflows/${workflow._id}/versions/1`).set("Authorization", admin);
    const v2 = await request(app).get(`/api/workflows/${workflow._id}/versions/2`).set("Authorization", admin);

    expect(v1.body.data.definition.stages.map((s: { key: string }) => s.key)).toEqual(["review"]);
    expect(v2.body.data.definition.stages.map((s: { key: string }) => s.key)).toEqual(["triage", "senior"]);
  });

  it("guards drafts against stale saves and empty re-publishes", async () => {
    const { create, saveDraft, publish } = await setup();
    const workflow = await create();
    await saveDraft(workflow._id, twoStage, 1).expect(200);

    expect((await saveDraft(workflow._id, twoStage, 1)).body.error.code).toBe("REVISION_CONFLICT");
    await publish(workflow._id, 2).expect(201);
    expect((await publish(workflow._id, 2)).body.error.code).toBe("NO_CHANGES");
  });

  it("makes published versions immutable", async () => {
    const { a } = await setup();
    const { workflowId } = await createPublishedWorkflow(a.org_admin);

    await runInOrganization(String(a.org_admin.organizationId), async () => {
      await expect(WorkflowVersion.updateOne({ workflowId }, { $set: { definition: {} } })).rejects.toThrow(ImmutableRecordError);
      await expect(WorkflowVersion.deleteOne({ workflowId })).rejects.toThrow(ImmutableRecordError);
    });
  });
});

describe("simulating a draft", () => {
  it("previews the route a sample claim would take", async () => {
    const { admin, create, saveDraft } = await setup();
    const workflow = await create();
    await saveDraft(workflow._id, twoStage, 1).expect(200);

    const simulate = (amount: number) =>
      request(app)
        .post(`/api/workflows/${workflow._id}/simulate`)
        .set("Authorization", admin)
        .send({ context: { claim: { amount } } });

    const high = await simulate(80000);
    const low = await simulate(1000);

    expect(high.body.data).toEqual({
      steps: [
        { stageKey: "triage", stageName: "Officer review", route: "default" },
        { stageKey: "senior", stageName: "Senior approval", route: "High value" },
      ],
      outcome: "approved",
    });
    expect(low.body.data.steps.map((s: { stageKey: string }) => s.stageKey)).toEqual(["triage"]);
  });

  it("refuses to simulate an invalid draft", async () => {
    const { admin, create, saveDraft } = await setup();
    const workflow = await create();
    await saveDraft(workflow._id, looping, 1).expect(200);

    const res = await request(app)
      .post(`/api/workflows/${workflow._id}/simulate`)
      .set("Authorization", admin)
      .send({ context: {} });
    expect(res.status).toBe(422);
  });
});

describe("linking workflows to products", () => {
  it("requires a published workflow", async () => {
    const { a, admin, create } = await setup();
    const product = await createProduct(a.org_admin);
    const draftOnly = await create();

    const res = await request(app).patch(`/api/products/${product._id}`).set("Authorization", admin).send({ workflowId: draftOnly._id });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("WORKFLOW_NOT_PUBLISHED");
  });

  it("refuses another organization's workflow", async () => {
    const { a, b, admin } = await setup();
    const product = await createProduct(a.org_admin);
    const { workflowId } = await createPublishedWorkflow(b.org_admin);

    const res = await request(app).patch(`/api/products/${product._id}`).set("Authorization", admin).send({ workflowId });
    expect(res.body.error.code).toBe("WORKFLOW_NOT_FOUND");
  });

  it("shows customers a product only once it has a form and a workflow", async () => {
    const { a, admin } = await setup();
    const { product } = await createClaimableProduct(a.org_admin);

    const visible = await request(app).get("/api/products").set("Authorization", bearer(a.customer));
    expect(visible.body.data.map((p: { _id: string }) => p._id)).toEqual([String(product._id)]);

    await request(app).patch(`/api/products/${product._id}`).set("Authorization", admin).send({ workflowId: null }).expect(200);
    const hidden = await request(app).get("/api/products").set("Authorization", bearer(a.customer));
    expect(hidden.body.data).toEqual([]);
  });
});

describe("workflow permissions and isolation", () => {
  it("lets only admins design and publish; claim handlers can read versions", async () => {
    const { a, create, publish } = await setup();
    const workflow = await create();
    await publish(workflow._id, 1).expect(201);

    for (const user of [a.claims_officer, a.reviewer]) {
      const edit = await request(app)
        .put(`/api/workflows/${workflow._id}/draft`)
        .set("Authorization", bearer(user))
        .send({ definition: twoStage, revision: 1 });
      const read = await request(app).get(`/api/workflows/${workflow._id}/versions/1`).set("Authorization", bearer(user));
      expect([edit.status, read.status]).toEqual([403, 200]);
    }

    const customer = await request(app).get(`/api/workflows/${workflow._id}/versions/1`).set("Authorization", bearer(a.customer));
    expect(customer.status).toBe(403);
  });

  it("hides another organization's workflows", async () => {
    const { b, create } = await setup();
    const workflow = await create();

    const res = await request(app).get(`/api/workflows/${workflow._id}`).set("Authorization", bearer(b.org_admin));
    const list = await request(app).get("/api/workflows").set("Authorization", bearer(b.org_admin));
    expect(res.status).toBe(404);
    expect(list.body.data).toEqual([]);
  });
});
