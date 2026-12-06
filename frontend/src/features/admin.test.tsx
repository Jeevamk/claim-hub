import { describe, expect, it } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { fakeApi, ok, profile, renderPage } from "@/test/render";
import { ProductsPage } from "./products/ProductsPage";
import { RulesPage } from "./rules/RulesPage";
import { UsersPage } from "./users/UsersPage";

const ADMIN = ["product:manage", "product:read", "form:manage", "workflow:manage", "rule:manage", "user:manage", "user:read"];
const page = (data: unknown[]) => ok(data, { page: 1, limit: 100, total: data.length, totalPages: 1 });

const product = {
  _id: "p1",
  name: "Motor Comprehensive",
  code: "NW-MOTOR",
  insuranceType: "vehicle",
  status: "active",
  coverage: { currency: "USD", maxClaimAmount: 40000, deductible: 250, claimWindowDays: 30 },
  eligibilityRules: [],
  requiredDocuments: [],
  formId: null,
  workflowId: null,
  updatedAt: "2026-12-01T10:00:00Z",
};

describe("products", () => {
  it("links a published form and maps its amount and date fields", async () => {
    const calls = fakeApi({
      "GET /auth/me": () => profile("org_admin", ADMIN),
      "GET /products": () => page([product]),
      "GET /forms": () => page([{ _id: "f1", name: "Motor claim", latestVersion: 2 }, { _id: "f2", name: "Unpublished", latestVersion: 0 }]),
      "GET /forms/f1/versions/2": () =>
        ok({
          schema: {
            sections: [
              {
                key: "s",
                title: "S",
                fields: [
                  { key: "claimAmount", label: "Claim amount", type: "number" },
                  { key: "incidentDate", label: "Incident date", type: "date" },
                  { key: "notes", label: "Notes", type: "text" },
                ],
              },
            ],
          },
        }),
      "PATCH /products/p1": () => ok(product),
    });
    const user = userEvent.setup();
    renderPage(<ProductsPage />, { path: "/products" });

    await user.click(await screen.findByRole("tab", { name: "Form" }));
    const formSelect = await screen.findByLabelText("Claim form");
    expect(within(formSelect).queryByText(/Unpublished/)).not.toBeInTheDocument(); // only published forms can be attached
    await user.selectOptions(formSelect, "f1");
    const amount = await screen.findByLabelText(/claim amount\?/);
    await waitFor(() => expect(within(amount).getByText("Claim amount")).toBeInTheDocument());
    expect(within(amount).queryByText("Notes")).not.toBeInTheDocument(); // number fields only
    await user.selectOptions(amount, "claimAmount");
    await user.selectOptions(screen.getByLabelText(/incident date\?/), "incidentDate");
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() =>
      expect(calls.find((c) => c.method === "PATCH")?.body).toEqual({ formId: "f1", fieldMapping: { amount: "claimAmount", incidentDate: "incidentDate" } }),
    );
  });

  it("refuses a deductible that is not below the maximum claim amount", async () => {
    fakeApi({ "GET /auth/me": () => profile("org_admin", ADMIN), "GET /products": () => page([product]) });
    const user = userEvent.setup();
    renderPage(<ProductsPage />, { path: "/products" });

    await user.click(await screen.findByRole("button", { name: "Edit coverage" }));
    await user.clear(screen.getByLabelText("Deductible"));
    await user.type(screen.getByLabelText("Deductible"), "50000");

    expect(screen.getByText("Must be lower than the maximum claim amount")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save changes" })).toBeDisabled();
  });
});

describe("business rules", () => {
  it("creates a rule from a condition and actions", async () => {
    const calls = fakeApi({
      "GET /auth/me": () => profile("org_admin", ADMIN),
      "GET /business-rules": () => page([]),
      "GET /products": () => page([product]),
      "POST /business-rules": () => ok({}),
    });
    const user = userEvent.setup();
    renderPage(<RulesPage />, { path: "/rules" });

    await user.click(await screen.findByRole("button", { name: /New rule/ }));
    await user.type(screen.getByLabelText(/^Name/), "High value");
    await user.click(screen.getByRole("button", { name: "Save rule" }));

    await waitFor(() =>
      expect(calls.find((c) => c.method === "POST")?.body).toMatchObject({
        name: "High value",
        condition: { op: ">", args: [{ var: "claim.amount" }, 15000] },
        actions: [{ type: "add_flag", flag: "senior_approval" }],
      }),
    );
  });
});

describe("users", () => {
  it("deactivates other users but never offers it on your own account", async () => {
    const calls = fakeApi({
      "GET /auth/me": () => profile("org_admin", ADMIN),
      "GET /users": () =>
        page([
          { _id: "u1", name: "Test User", email: "user@test.dev", role: "org_admin", isActive: true },
          { _id: "u2", name: "Marcus Reid", email: "officer@test.dev", role: "claims_officer", isActive: true },
        ]),
      "PATCH /users/u2": () => ok({}),
    });
    const user = userEvent.setup();
    renderPage(<UsersPage />, { path: "/users" });

    expect(await screen.findByText("(you)")).toBeInTheDocument();
    const buttons = screen.getAllByRole("button", { name: "Deactivate" });
    expect(buttons).toHaveLength(1);
    await user.click(buttons[0]);

    await waitFor(() => expect(calls.find((c) => c.method === "PATCH")?.body).toEqual({ isActive: false }));
  });
});
