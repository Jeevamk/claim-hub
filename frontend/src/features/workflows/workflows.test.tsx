import { describe, expect, it } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { analyzeWorkflow, type WorkflowDefinition } from "@claimhub/shared";
import { fakeApi, ok, profile, renderPage } from "@/test/render";
import { addStage, removeStage, renameStage } from "./model";
import { WorkflowBuilderPage } from "./WorkflowBuilderPage";

const definition = (): WorkflowDefinition => ({
  entry: [{ to: "triage" }],
  stages: [
    {
      key: "triage",
      name: "Officer review",
      assigneeRoles: ["claims_officer"],
      requiredApprovals: 1,
      onApprove: [{ when: { op: ">", args: [{ var: "claim.amount" }, 10000] }, to: "senior" }, { to: "approved" }],
      rejection: { allowed: true, requireReason: true },
      canRequestInfo: true,
    },
    {
      key: "senior",
      name: "Senior approval",
      assigneeRoles: ["reviewer"],
      requiredApprovals: 2,
      onApprove: [{ to: "approved" }],
      rejection: { allowed: true, requireReason: true },
      canRequestInfo: true,
    },
  ],
});

describe("workflow model", () => {
  it("renames a stage and every route leading to it", () => {
    const renamed = renameStage(definition(), "senior", "seniorApproval");
    expect(renamed.stages[0].onApprove[0].to).toBe("seniorApproval");
    expect(analyzeWorkflow(renamed).valid).toBe(true);
  });

  it("keeps the flow connected when a stage is removed", () => {
    const without = removeStage(definition(), "senior");
    expect(without.stages[0].onApprove[0].to).toBe("approved");
    expect(analyzeWorkflow(without).valid).toBe(true);
  });

  it("adds stages the analyzer accepts once something routes to them", () => {
    const { definition: next, key } = addStage(definition());
    const routed = { ...next, entry: [{ to: key }] as WorkflowDefinition["entry"] };
    expect(analyzeWorkflow(routed).issues.filter((i) => i.code !== "UNREACHABLE_STAGE")).toEqual([]);
  });
});

const record = () =>
  ok({
    workflow: {
      _id: "w1",
      name: "Motor approval",
      status: "active",
      draft: { definition: definition(), revision: 2, updatedAt: "2026-12-01T10:00:00Z" },
      publishedRevision: 1,
      latestVersion: 1,
      updatedAt: "2026-12-01T10:00:00Z",
    },
    issues: [],
  });

describe("workflow builder", () => {
  it("simulates where a claim goes as the amount changes", async () => {
    fakeApi({ "GET /auth/me": () => profile("org_admin", ["workflow:manage"]), "GET /workflows/w1": () => record() });
    const user = userEvent.setup();
    renderPage(<WorkflowBuilderPage />, { path: "/workflows/w1", route: "/workflows/:id" });

    const path = await screen.findByRole("list", { name: "Simulated path" });
    expect(path).toHaveTextContent("Officer review");
    expect(path).not.toHaveTextContent("Senior approval");

    await user.clear(screen.getByLabelText("Claim amount"));
    await user.type(screen.getByLabelText("Claim amount"), "25000");
    expect(screen.getByRole("list", { name: "Simulated path" })).toHaveTextContent("Senior approval");
  });

  it("offers the answers of the forms whose products use this workflow", async () => {
    fakeApi({
      "GET /auth/me": () => profile("org_admin", ["workflow:manage"]),
      "GET /workflows/w1": () => record(),
      "GET /products": () =>
        ok([{ _id: "p1", formId: "f1", workflowId: "w1" }, { _id: "p2", formId: "f2", workflowId: "other" }], { page: 1, limit: 100, total: 2, totalPages: 1 }),
      "GET /forms": () => ok([{ _id: "f1", name: "Motor", latestVersion: 2 }, { _id: "f2", name: "Home", latestVersion: 1 }], { page: 1, limit: 100, total: 2, totalPages: 1 }),
      "GET /forms/f1/versions/2": () =>
        ok({ schema: { sections: [{ key: "s", title: "S", fields: [{ key: "incidentType", label: "What happened?", type: "select", options: [{ value: "theft", label: "Theft" }] }] }] } }),
      "GET /forms/f2/versions/1": () => ok({ schema: { sections: [{ key: "s", title: "S", fields: [{ key: "roofDamage", label: "Roof damage", type: "checkbox" }] }] } }),
    });
    const user = userEvent.setup();
    renderPage(<WorkflowBuilderPage />, { path: "/workflows/w1", route: "/workflows/:id" });

    // Officer review already routes on claim.amount; its condition field list now includes the linked form's answers
    const fieldSelect = (await screen.findAllByLabelText("Field"))[0];
    await waitFor(() => expect(within(fieldSelect).getByRole("option", { name: "Answer: What happened?" })).toBeInTheDocument());
    expect(within(fieldSelect).queryByRole("option", { name: "Answer: Roof damage" })).not.toBeInTheDocument(); // another workflow's form
    await user.selectOptions(fieldSelect, "answers.incidentType");
    expect(screen.getAllByLabelText("Value")[0]).toHaveDisplayValue("Theft");
  });

  it("blocks publishing when routes form a loop", async () => {
    fakeApi({ "GET /auth/me": () => profile("org_admin", ["workflow:manage"]), "GET /workflows/w1": () => record() });
    const user = userEvent.setup();
    renderPage(<WorkflowBuilderPage />, { path: "/workflows/w1", route: "/workflows/:id" });

    // Senior approval now sends claims back to Officer review, which can send them to Senior approval
    const steps = await screen.findByRole("list", { name: "Workflow steps" });
    await user.click(within(steps).getByRole("button", { name: /^2\s*Senior approval/ }));
    await user.selectOptions(screen.getByLabelText("Default destination"), "triage");

    expect(await screen.findAllByText(/loop/i)).not.toHaveLength(0);
    expect(screen.getByRole("button", { name: /Publish/ })).toBeDisabled();
  });
});
