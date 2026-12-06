import { describe, expect, it } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { fail, fakeApi, ok, profile, renderPage } from "@/test/render";
import { FormBuilderPage } from "./FormBuilderPage";

const ADMIN = ["form:manage", "form:publish", "form:read"];

const record = (revision = 3, publishedRevision = 3) =>
  ok({
    form: {
      _id: "f1",
      name: "Motor claim",
      status: "active",
      draft: {
        revision,
        updatedAt: "2026-12-01T10:00:00Z",
        schema: {
          sections: [
            {
              key: "costs",
              title: "Costs",
              fields: [
                { key: "repair", label: "Repair", type: "number" },
                { key: "total", label: "Total", type: "number", calculate: { op: "+", args: [{ var: "repair" }, 0] } },
              ],
            },
          ],
        },
      },
      publishedRevision,
      latestVersion: 1,
      hasUnpublishedChanges: revision !== publishedRevision,
      updatedAt: "2026-12-01T10:00:00Z",
    },
    issues: [],
  });

const open = () => renderPage(<FormBuilderPage />, { path: "/forms/f1", route: "/forms/:id" });

describe("form builder", () => {
  it("adds a field from the palette and saves the draft with its revision", async () => {
    const calls = fakeApi({
      "GET /auth/me": () => profile("org_admin", ADMIN),
      "GET /forms/f1": () => record(),
      "PUT /forms/f1/draft": () => ok({ form: { draft: { revision: 4 } }, issues: [] }),
    });
    const user = userEvent.setup();
    open();

    await user.click(await screen.findByRole("button", { name: /Add Date/ }));
    expect(screen.getByLabelText("Label")).toHaveValue("New date");
    await user.clear(screen.getByLabelText("Label"));
    await user.type(screen.getByLabelText("Label"), "Incident date");
    await user.click(screen.getByRole("button", { name: /Save draft/ }));

    await waitFor(() => expect(calls.some((c) => c.method === "PUT")).toBe(true));
    const body = calls.find((c) => c.method === "PUT")!.body as { revision: number; schema: { sections: Array<{ fields: Array<{ label: string; type: string }> }> } };
    expect(body.revision).toBe(3);
    expect(body.schema.sections[0].fields.at(-1)).toMatchObject({ label: "Incident date", type: "date" });
  });

  it("flags a circular calculation on the field and blocks publishing", async () => {
    fakeApi({ "GET /auth/me": () => profile("org_admin", ADMIN), "GET /forms/f1": () => record(4, 3) });
    const user = userEvent.setup();
    open();

    // Make Repair calculated from Total, while Total is calculated from Repair
    await user.click(await screen.findByRole("button", { name: /^Repair/ }));
    await user.click(screen.getByRole("tab", { name: "Logic" }));
    await user.selectOptions(screen.getByLabelText("Calculated value"), "add");
    await user.click(within(screen.getByRole("group", { name: "Fields to add" })).getByLabelText("Total"));

    expect(await screen.findAllByText(/Circular dependency: /)).not.toHaveLength(0);
    expect(screen.getByRole("button", { name: /Publish/ })).toBeDisabled();
  });

  it("adds a custom validation check that compares two fields, without writing code", async () => {
    const calls = fakeApi({
      "GET /auth/me": () => profile("org_admin", ADMIN),
      "GET /forms/f1": () => record(),
      "PUT /forms/f1/draft": () => ok({ form: { draft: { revision: 4 } }, issues: [] }),
    });
    const user = userEvent.setup();
    open();

    await user.click(await screen.findByRole("button", { name: /^Total/ }));
    await user.click(screen.getByRole("tab", { name: "Validation" }));
    await user.click(screen.getByRole("button", { name: /Add check/ }));
    // "Total must be at least Repair"
    await user.selectOptions(screen.getAllByLabelText("Compare with")[0], "field");
    await user.selectOptions(screen.getByLabelText("Other field"), "repair");
    const message = screen.getByLabelText("Message for check 1");
    await user.clear(message);
    await user.type(message, "Total cannot be less than the repair cost");
    await user.click(screen.getByRole("button", { name: /Save draft/ }));

    await waitFor(() => expect(calls.some((c) => c.method === "PUT")).toBe(true));
    const saved = calls.find((c) => c.method === "PUT")!.body as { schema: { sections: Array<{ fields: Array<Record<string, unknown>> }> } };
    expect(saved.schema.sections[0].fields[1].rules).toEqual([
      { assert: { op: ">=", args: [{ var: "total" }, { var: "repair" }] }, message: "Total cannot be less than the repair cost" },
    ]);
  });

  it("refuses to overwrite someone else's save", async () => {
    fakeApi({
      "GET /auth/me": () => profile("org_admin", ADMIN),
      "GET /forms/f1": () => record(),
      "PUT /forms/f1/draft": () => fail(409, "REVISION_CONFLICT", "This form was changed by someone else."),
    });
    const user = userEvent.setup();
    open();

    await user.click(await screen.findByRole("button", { name: /Add Short text/ }));
    await user.click(screen.getByRole("button", { name: /Save draft/ }));

    expect(await screen.findByText("Someone else changed this form")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reload" })).toBeInTheDocument();
  });

  it("previews the form with the customer's renderer", async () => {
    fakeApi({ "GET /auth/me": () => profile("org_admin", ADMIN), "GET /forms/f1": () => record() });
    const user = userEvent.setup();
    open();

    await user.click(await screen.findByRole("tab", { name: /Preview/ }));
    await user.type(screen.getByLabelText("Repair"), "250");
    expect(screen.getByText("250")).toBeInTheDocument(); // the calculated total
  });
});
