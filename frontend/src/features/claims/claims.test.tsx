import { describe, expect, it } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { fakeApi, ok, profile, renderPage } from "@/test/render";
import { ClaimDetailPage } from "./ClaimDetailPage";
import { ClaimsQueuePage } from "./ClaimsQueuePage";
import { MyClaimsPage } from "./MyClaimsPage";

const OFFICER = ["claim:read_all", "claim:review", "claim:decide", "claim:assign", "document:upload", "document:verify"];

const schema = {
  sections: [
    {
      key: "incident",
      title: "Incident",
      fields: [
        { key: "incidentType", label: "What happened?", type: "select", options: [{ value: "theft", label: "Theft" }, { value: "collision", label: "Collision" }] },
        { key: "policeReport", label: "Police report number", type: "text", visibleWhen: { op: "==", args: [{ var: "incidentType" }, "theft"] } },
        { key: "repair", label: "Repair", type: "number" },
        { key: "towing", label: "Towing", type: "number" },
        { key: "total", label: "Total claimed", type: "number", calculate: { op: "+", args: [{ var: "repair" }, { var: "towing" }] } },
      ],
    },
  ],
};

const claim = {
  _id: "c1",
  claimNumber: "CLM-2026-000042",
  status: "in_review",
  priority: "high",
  flags: ["senior_approval"],
  amount: 1300,
  currency: "USD",
  insuranceType: "vehicle",
  incidentDate: "2026-11-30",
  submittedAt: "2026-12-01T10:00:00Z",
  decidedAt: null,
  dueAt: new Date(Date.now() + 5 * 3_600_000).toISOString(),
  createdAt: "2026-12-01T09:00:00Z",
  updatedAt: "2026-12-01T10:00:00Z",
  currentStage: { key: "triage", name: "Officer review" },
  productId: { _id: "p1", name: "Motor Comprehensive", code: "NW-MOTOR", insuranceType: "vehicle" },
  customerId: { _id: "cu1", name: "James Carter", email: "james@test.dev" },
  policyId: { _id: "po1", policyNumber: "POL-000001", startDate: "2026-01-01", endDate: "2027-01-01", sumInsured: 40000, status: "active" },
  assignedTo: null,
  // A stale or forged total and a hidden answer: the page must recompute and hide them
  answers: { incidentType: "collision", policeReport: "SHOULD-NOT-SHOW", repair: 1000, towing: 300, total: 999999 },
  formVersion: 1,
  workflowVersion: 2,
  workflow: { escalated: false, approvals: [] },
  requiredDocuments: [{ key: "repair_estimate", label: "Repair estimate" }],
  extraDocuments: [],
  infoRequests: [],
  eligibility: { passed: true, failures: [] },
  decision: null,
};

const detail = (actions: string[]) =>
  ok({
    claim,
    formVersion: { version: 1, schema },
    workflow: { version: 2, stages: [{ key: "triage", name: "Officer review", assigneeRoles: ["claims_officer"] }] },
    actions,
    history: [{ _id: "h1", action: "claim.submitted", actorId: { _id: "cu1", name: "James Carter", role: "customer" }, actorRole: "customer", at: "2026-12-01T10:00:00Z", internal: false, details: { claimNumber: "CLM-2026-000042" } }],
  });

const documents = ok([
  { _id: "d1", documentKey: "repair_estimate", originalName: "estimate.pdf", mimeType: "application/pdf", size: 20480, status: "pending", uploadedBy: { _id: "cu1", name: "James Carter", role: "customer" }, verifiedBy: null, verifiedAt: null, createdAt: "2026-12-01T09:30:00Z", comments: [] },
]);

describe("claim detail", () => {
  it("shows answers through the form engine: option labels, recomputed totals, hidden fields left out", async () => {
    fakeApi({ "GET /auth/me": () => profile("claims_officer", OFFICER), "GET /claims/c1": () => detail([]), "GET /claims/c1/documents": () => documents });
    renderPage(<ClaimDetailPage />, { path: "/claims/c1", route: "/claims/:id" });

    expect(await screen.findByRole("heading", { name: "CLM-2026-000042" })).toBeInTheDocument();
    expect(screen.getByText("Collision")).toBeInTheDocument();
    expect(screen.getByText("1,300")).toBeInTheDocument();
    expect(screen.queryByText("999,999")).not.toBeInTheDocument();
    expect(screen.queryByText("SHOULD-NOT-SHOW")).not.toBeInTheDocument();
    expect(await screen.findByText("estimate.pdf")).toBeInTheDocument();
  });

  it("offers only the server's actions and sends a rejection with its reason", async () => {
    const calls = fakeApi({
      "GET /auth/me": () => profile("claims_officer", OFFICER),
      "GET /claims/c1": () => detail(["approve", "reject", "request_info"]),
      "GET /claims/c1/documents": () => documents,
      "POST /claims/c1/actions": () => ok({ ...claim, status: "rejected" }),
    });
    const user = userEvent.setup();
    renderPage(<ClaimDetailPage />, { path: "/claims/c1", route: "/claims/:id" });

    await user.click(await screen.findByRole("button", { name: "Reject" }));
    expect(screen.queryByRole("button", { name: "Escalate" })).not.toBeInTheDocument();
    const dialog = await screen.findByRole("dialog");
    const confirm = within(dialog).getByRole("button", { name: "Reject claim" });
    expect(confirm).toBeDisabled(); // a reason is required
    await user.type(within(dialog).getByLabelText(/Reason/), "Not covered");
    await user.click(confirm);

    await waitFor(() => expect(calls.find((c) => c.method === "POST")?.body).toEqual({ type: "reject", reason: "Not covered" }));
  });

  it("lets staff verify a pending document", async () => {
    const calls = fakeApi({
      "GET /auth/me": () => profile("claims_officer", OFFICER),
      "GET /claims/c1": () => detail(["approve"]),
      "GET /claims/c1/documents": () => documents,
      "PATCH /documents/d1/verification": () => ok({}),
    });
    const user = userEvent.setup();
    renderPage(<ClaimDetailPage />, { path: "/claims/c1", route: "/claims/:id" });

    await user.click(await screen.findByRole("button", { name: "Verify estimate.pdf" }));
    await waitFor(() => expect(calls.find((c) => c.method === "PATCH")?.body).toEqual({ status: "verified" }));
  });
});

describe("claims queue", () => {
  it("starts officers on their actionable claims and searches on the server", async () => {
    const calls = fakeApi({
      "GET /auth/me": () => profile("claims_officer", OFFICER),
      "GET /claims": () => ok([claim], { page: 1, limit: 20, total: 1, totalPages: 1 }),
      "GET /products": () => ok([{ _id: "p1", name: "Motor Comprehensive" }], { page: 1, limit: 100, total: 1, totalPages: 1 }),
    });
    const user = userEvent.setup();
    renderPage(<ClaimsQueuePage />, { path: "/claims" });

    expect(await screen.findByRole("heading", { name: "Intake queue" })).toBeInTheDocument();
    expect(await screen.findByText("CLM-2026-000042")).toBeInTheDocument();
    expect(calls.find((c) => c.path === "/claims")?.search.get("queue")).toBe("actionable");

    await user.type(screen.getByRole("searchbox", { name: "Search claims" }), "carter");
    await waitFor(() => expect(calls.some((c) => c.path === "/claims" && c.search.get("search") === "carter")).toBe(true));
  });
});

describe("my claims", () => {
  it("lists the customer's claims with the next step for each", async () => {
    fakeApi({
      "GET /auth/me": () => profile("customer", ["claim:create", "claim:read_own"]),
      "GET /claims": () =>
        ok(
          [
            { ...claim, _id: "c2", claimNumber: null, status: "draft", amount: null },
            { ...claim, status: "info_requested" },
          ],
          { page: 1, limit: 10, total: 2, totalPages: 1 },
        ),
      "GET /claims/c1": () => detail(["respond"]),
    });
    renderPage(<MyClaimsPage />, { path: "/my-claims" });

    expect(await screen.findByRole("link", { name: /Continue/ })).toHaveAttribute("href", "/claims/c2/edit");
    expect(screen.getByRole("link", { name: /Reply/ })).toHaveAttribute("href", "/claims/c1");
  });
});
