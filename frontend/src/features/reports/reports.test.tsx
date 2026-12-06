import { describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { fakeApi, ok, profile, renderPage } from "@/test/render";
import { AuditLogPage } from "@/features/audit/AuditLogPage";
import { OrganizationsPage } from "@/features/organizations/OrganizationsPage";
import { NotificationBell } from "@/layout/NotificationBell";
import { DashboardPage } from "./DashboardPage";
import { ReportsPage } from "./ReportsPage";

const STAFF = ["dashboard:view", "report:view", "product:read", "audit:read"];
const products = () => ok([{ _id: "p1", name: "Motor Comprehensive" }], { page: 1, limit: 100, total: 1, totalPages: 1 });

const summary = ok({
  claims: { total: 42, pending: 12, infoRequested: 3, approved: 20, rejected: 10 },
  amounts: { requested: 250000, approved: 120000 },
  averageProcessingHours: 30,
  deadlines: {
    withinHours: 24,
    approaching: 2,
    overdue: 1,
    claims: [{ _id: "c1", claimNumber: "CLM-2026-000007", dueAt: new Date(Date.now() - 3_600_000).toISOString(), priority: "urgent", amount: 4000, currentStage: { name: "Officer review" }, overdue: true }],
  },
});

describe("dashboard", () => {
  it("leads with the claims waiting for a decision and lists the most urgent deadlines", async () => {
    fakeApi({ "GET /auth/me": () => profile("claims_officer", STAFF), "GET /dashboard/summary": () => summary, "GET /products": products });
    renderPage(<DashboardPage />, { path: "/dashboard" });

    const hero = await screen.findByText("Waiting for a decision", { selector: "p" });
    expect(hero.parentElement).toHaveTextContent("12");
    expect(screen.getByText("30 h")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: /Approved 20 \(48%\), Rejected 10 \(24%\)/ })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "CLM-2026-000007" })).toHaveAttribute("href", "/claims/c1");
  });

  it("applies the filters to the server query", async () => {
    const calls = fakeApi({ "GET /auth/me": () => profile("claims_officer", STAFF), "GET /dashboard/summary": () => summary, "GET /products": products });
    const user = userEvent.setup();
    renderPage(<DashboardPage />, { path: "/dashboard" });

    await screen.findByText("Claims submitted");
    expect(calls.find((c) => c.path === "/dashboard/summary")?.search.get("from")).toMatch(/T00:00:00.000Z$/);
    await user.selectOptions(screen.getByLabelText("Insurance type"), "travel");
    await user.selectOptions(screen.getByLabelText("Date range"), "all");
    await user.selectOptions(screen.getByLabelText("Status"), "Waiting for a decision");

    await waitFor(() => {
      const last = calls.filter((c) => c.path === "/dashboard/summary").at(-1)!;
      expect(last.search.get("insuranceType")).toBe("travel");
      expect(last.search.get("from")).toBeNull();
      expect(last.search.get("status")).toBe("in_review,info_requested");
    });
  });
});

describe("reports", () => {
  const routes = {
    "GET /auth/me": () => profile("org_admin", STAFF),
    "GET /products": products,
    "GET /reports/volume": () =>
      ok({ interval: "week", buckets: [{ period: "2026-11-23", total: 5, pending: 1, approved: 3, rejected: 1 }, { period: "2026-11-30", total: 2, pending: 2, approved: 0, rejected: 0 }] }),
    "GET /reports/products": (url: URL) =>
      url.searchParams.get("format") === "csv"
        ? { status: 200, body: "productCode,productName\r\nNW-MOTOR,Motor" }
        : ok([
            { productId: "p1", productName: "Motor Comprehensive", productCode: "NW-MOTOR", insuranceType: "vehicle", claims: 7, pending: 3, approved: 3, rejected: 1, approvalRate: 75, averageProcessingHours: 20, minProcessingHours: 4, maxProcessingHours: 60, requestedAmount: 9000, approvedAmount: 5000, averageClaimAmount: 1285.71 },
          ]),
  };

  it("charts claims per period with a table view of the same numbers", async () => {
    fakeApi(routes);
    const user = userEvent.setup();
    renderPage(<ReportsPage />, { path: "/reports" });

    expect(await screen.findByRole("img", { name: /Approved 3, Rejected 1, Waiting for a decision 1/ })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Show table" }));
    const table = screen.getAllByRole("table")[0];
    expect(within(table).getAllByRole("row")).toHaveLength(3);
    expect(screen.getByRole("meter", { name: "Motor Comprehensive approval rate" })).toHaveAttribute("aria-valuenow", "75");
  });

  it("exports the product report as CSV with the same filters", async () => {
    const calls = fakeApi(routes);
    URL.createObjectURL = vi.fn(() => "blob:report");
    URL.revokeObjectURL = vi.fn();
    // jsdom cannot follow a download link; the request and its filters are what matter here
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    const user = userEvent.setup();
    renderPage(<ReportsPage />, { path: "/reports?type=vehicle" });

    await user.click(await screen.findByRole("button", { name: /Export CSV/ }));
    await waitFor(() => {
      const csv = calls.find((c) => c.search.get("format") === "csv");
      expect(csv?.search.get("insuranceType")).toBe("vehicle");
    });
    await waitFor(() => expect(click).toHaveBeenCalledOnce());
  });
});

describe("audit log", () => {
  it("shows who did what and filters by action on the server", async () => {
    const calls = fakeApi({
      "GET /auth/me": () => profile("org_admin", STAFF),
      "GET /audit-logs": () =>
        ok(
          [
            {
              _id: "a1",
              entityType: "claim",
              entityId: "c1",
              action: "claim.answers_changed",
              actorId: { _id: "u2", name: "James Carter", role: "customer" },
              actorRole: "customer",
              changes: [{ field: "claimAmount", from: 100, to: 450 }],
              internal: false,
              at: "2026-12-01T10:00:00Z",
            },
          ],
          { page: 1, limit: 25, total: 1, totalPages: 1 },
        ),
    });
    const user = userEvent.setup();
    renderPage(<AuditLogPage />, { path: "/audit" });

    expect(await screen.findByText("claimAmount: 100 → 450")).toBeInTheDocument();
    expect(screen.getByText("James Carter")).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText("Action"), "claim.approved");
    await waitFor(() => expect(calls.filter((c) => c.path === "/audit-logs").at(-1)?.search.get("action")).toBe("claim.approved"));
  });
});

describe("organizations", () => {
  it("creates an organization together with its first admin", async () => {
    const calls = fakeApi({
      "GET /auth/me": () => profile("super_admin", ["organization:manage"]),
      "GET /organizations": () => ok([], { page: 1, limit: 20, total: 0, totalPages: 0 }),
      "POST /organizations": () => ok({}),
    });
    const user = userEvent.setup();
    renderPage(<OrganizationsPage />, { path: "/organizations" });

    await user.click(await screen.findByRole("button", { name: /New organization/ }));
    const dialog = screen.getByRole("dialog");
    await user.type(within(dialog).getByLabelText(/^Name/, { selector: "#o-name" }), "Cedar Mutual");
    expect(within(dialog).getByLabelText(/Short name/)).toHaveValue("cedar-mutual");
    await user.type(within(dialog).getByLabelText(/^Name/, { selector: "#o-admin-name" }), "Ada Admin");
    await user.type(within(dialog).getByLabelText(/^Email/, { selector: "#o-admin-email" }), "ada@cedar.test");
    await user.type(within(dialog).getByLabelText(/Temporary password/), "Password123!");
    await user.click(within(dialog).getByRole("button", { name: "Create organization" }));

    await waitFor(() =>
      expect(calls.find((c) => c.method === "POST")?.body).toEqual({
        name: "Cedar Mutual",
        slug: "cedar-mutual",
        admin: { name: "Ada Admin", email: "ada@cedar.test", password: "Password123!" },
      }),
    );
  });
});

describe("confirming a suspension", () => {
  const org = { _id: "o9", name: "Harbor Mutual", slug: "harbor", status: "active", createdAt: "2026-05-20T00:00:00Z" };

  it("asks in a themed dialog, starting on Cancel, and suspends only when confirmed", async () => {
    const calls = fakeApi({
      "GET /auth/me": () => profile("super_admin", ["organization:manage"]),
      "GET /organizations": () => ok([org], { page: 1, limit: 20, total: 1, totalPages: 1 }),
      "PATCH /organizations/o9": () => ok({ ...org, status: "suspended" }),
    });
    const user = userEvent.setup();
    renderPage(<OrganizationsPage />, { path: "/organizations" });

    const openMenu = async () => {
      await user.click(await screen.findByRole("button", { name: "Actions for Harbor Mutual" }));
      await user.click(await screen.findByRole("menuitem", { name: "Suspend" }));
    };

    await openMenu();
    let dialog = await screen.findByRole("dialog", { name: /Suspend Harbor Mutual\?/ });
    expect(within(dialog).getByRole("button", { name: "Cancel" })).toHaveFocus(); // Enter never suspends by accident
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(calls.some((c) => c.method === "PATCH")).toBe(false);

    await openMenu();
    dialog = await screen.findByRole("dialog", { name: /Suspend Harbor Mutual\?/ });
    await user.click(within(dialog).getByRole("button", { name: "Suspend organization" }));

    await waitFor(() => expect(calls.find((c) => c.method === "PATCH")?.body).toEqual({ status: "suspended" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });
});

describe("notifications", () => {
  it("shows the unread count and marks everything read", async () => {
    let unread = 2;
    const calls = fakeApi({
      "GET /auth/me": () => profile("customer", []),
      "GET /notifications": () =>
        ok([{ _id: "n1", type: "claim_approved", title: "Claim CLM-1 approved", message: "Your claim was approved.", claimId: "c1", readAt: null, createdAt: "2026-12-01T10:00:00Z" }], {
          page: 1,
          limit: 10,
          total: 1,
          totalPages: 1,
          unread,
        }),
      "POST /notifications/read-all": () => {
        unread = 0;
        return ok({});
      },
    });
    const user = userEvent.setup();
    renderPage(<NotificationBell />, { path: "/" });

    const bell = await screen.findByRole("button", { name: "Notifications, 2 unread" });
    await user.click(bell);
    expect(await screen.findByText("Claim CLM-1 approved")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Mark all read/ }));

    await waitFor(() => expect(calls.some((c) => c.path === "/notifications/read-all")).toBe(true));
    await user.keyboard("{Escape}"); // the open menu hides the page from assistive tech
    expect(await screen.findByRole("button", { name: "Notifications" })).toBeInTheDocument();
  });
});
