import { describe, expect, it } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { fail, fakeApi, ok, profile, renderPage } from "@/test/render";
import { ClaimFormPage } from "./ClaimFormPage";

const CUSTOMER = ["claim:create", "claim:read_own", "document:upload"];

const schema = {
  sections: [
    {
      key: "main",
      title: "Incident",
      fields: [
        { key: "incidentDate", label: "Incident date", type: "date", required: true },
        { key: "claimAmount", label: "Claim amount", type: "number", required: true, min: 0 },
      ],
    },
  ],
};

const draft = (answers: Record<string, unknown> = {}, requiredDocuments: unknown[] = []) =>
  ok({
    claim: {
      _id: "c1",
      claimNumber: null,
      status: "draft",
      priority: "normal",
      flags: [],
      amount: null,
      currency: "USD",
      answers,
      formVersion: 1,
      productId: { _id: "p1", name: "Motor Comprehensive", code: "NW-MOTOR", insuranceType: "vehicle", requiredDocuments },
      policyId: { _id: "po1", policyNumber: "POL-000001" },
      customerId: { _id: "u1", name: "Test User", email: "user@test.dev" },
      requiredDocuments: [],
      extraDocuments: [],
      infoRequests: [],
    },
    formVersion: { version: 1, schema },
    workflow: null,
    actions: ["edit", "submit", "delete"],
    history: [],
  });

const complete = { incidentDate: "2026-11-30", claimAmount: 1200 };

describe("claim form", () => {
  it("saves answers as a draft shortly after the customer stops typing", async () => {
    const calls = fakeApi({
      "GET /auth/me": () => profile("customer", CUSTOMER),
      "GET /claims/c1": () => draft(),
      "GET /claims/c1/documents": () => ok([]),
      "PATCH /claims/c1/answers": () => ok({}),
    });
    const user = userEvent.setup();
    renderPage(<ClaimFormPage />, { path: "/claims/c1/edit", route: "/claims/:id/edit" });

    await user.type(await screen.findByLabelText(/Claim amount/), "450");

    await waitFor(() => expect(calls.filter((c) => c.method === "PATCH").at(-1)?.body).toEqual({ answers: { claimAmount: 450 } }), { timeout: 3000 });
    expect(await screen.findByText("Draft saved")).toBeInTheDocument();
  });

  it("checks the answers before submitting and never calls the server with missing fields", async () => {
    const calls = fakeApi({
      "GET /auth/me": () => profile("customer", CUSTOMER),
      "GET /claims/c1": () => draft({ claimAmount: 100 }),
      "GET /claims/c1/documents": () => ok([]),
    });
    const user = userEvent.setup();
    renderPage(<ClaimFormPage />, { path: "/claims/c1/edit", route: "/claims/:id/edit" });

    await user.click(await screen.findByRole("button", { name: /Submit claim/ }));

    expect(await screen.findByText("Incident date is required")).toBeInTheDocument();
    expect(calls.some((c) => c.path === "/claims/c1/submit")).toBe(false);
  });

  it("asks for required documents before submitting", async () => {
    fakeApi({
      "GET /auth/me": () => profile("customer", CUSTOMER),
      "GET /claims/c1": () => draft(complete, [{ key: "photos", label: "Photos of the damage", acceptedTypes: ["image/png"], mandatory: true }]),
      "GET /claims/c1/documents": () => ok([]),
    });
    const user = userEvent.setup();
    renderPage(<ClaimFormPage />, { path: "/claims/c1/edit", route: "/claims/:id/edit" });

    await user.click(await screen.findByRole("button", { name: /Submit claim/ }));

    const problem = await screen.findByRole("alert");
    expect(problem).toHaveTextContent("Upload the required documents");
    expect(problem).toHaveTextContent("Photos of the damage");
  });

  it("shows every eligibility problem the server reports", async () => {
    fakeApi({
      "GET /auth/me": () => profile("customer", CUSTOMER),
      "GET /claims/c1": () => draft(complete),
      "GET /claims/c1/documents": () => ok([]),
      "POST /claims/c1/submit": () => ({
        ...fail(422, "NOT_ELIGIBLE", "This claim does not meet the product's eligibility rules"),
        body: {
          success: false,
          error: {
            code: "NOT_ELIGIBLE",
            message: "This claim does not meet the product's eligibility rules",
            details: [
              { key: "withinSumInsured", name: "Within sum insured", message: "The claimed amount exceeds the policy's sum insured" },
              { key: "withinClaimWindow", name: "Filed within claim window", message: "The claim was filed too long after the incident" },
            ],
          },
        },
      }),
    });
    const user = userEvent.setup();
    renderPage(<ClaimFormPage />, { path: "/claims/c1/edit", route: "/claims/:id/edit" });

    await user.click(await screen.findByRole("button", { name: /Submit claim/ }));

    const problem = await screen.findByRole("alert");
    expect(problem).toHaveTextContent("eligibility rules");
    expect(problem).toHaveTextContent("exceeds the policy's sum insured");
    expect(problem).toHaveTextContent("filed too long after the incident");
  });
});
