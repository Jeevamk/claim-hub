import { useState } from "react";
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { FormSchema } from "@claimhub/shared";
import { FormRenderer, type Answers } from "./FormRenderer";

const op = (name: string, ...args: unknown[]) => ({ op: name, args }) as never;
const v = (name: string) => ({ var: name }) as never;

const schema: FormSchema = {
  sections: [
    {
      key: "main",
      title: "Incident",
      fields: [
        { key: "type", label: "What happened?", type: "select", required: true, options: [{ value: "theft", label: "Theft" }, { value: "collision", label: "Collision" }] },
        { key: "police", label: "Police report number", type: "text", visibleWhen: op("==", v("type"), "theft"), requiredWhen: op("==", v("type"), "theft") },
        { key: "items", label: "Damaged items", type: "group", itemLabel: "Item", fields: [{ key: "cost", label: "Cost", type: "number" }] },
        { key: "total", label: "Total", type: "number", calculate: op("sum", v("items"), "cost") },
      ],
    },
  ],
};

/** The renderer is controlled; this harness keeps the answers like a real page does. */
const Harness = ({ initial = {} }: { initial?: Answers }) => {
  const [answers, setAnswers] = useState<Answers>(initial);
  return <FormRenderer schema={schema} answers={answers} onChange={setAnswers} />;
};

describe("FormRenderer", () => {
  it("shows a conditional field only when its condition holds, and marks it required", async () => {
    const user = userEvent.setup();
    render(<Harness />);

    expect(screen.queryByLabelText(/Police report number/)).not.toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText(/What happened/), "theft");

    const police = screen.getByLabelText(/Police report number/);
    expect(police).toBeInTheDocument();
    expect(screen.getByText("Police report number").parentElement).toHaveTextContent("*");
  });

  it("adds group rows and recalculates the total as the customer types", async () => {
    const user = userEvent.setup();
    render(<Harness />);

    await user.click(screen.getByRole("button", { name: "Add item" }));
    await user.click(screen.getByRole("button", { name: "Add item" }));
    const costs = screen.getAllByLabelText("Cost");
    await user.type(costs[0], "120");
    await user.type(costs[1], "80");

    expect(screen.getByText("200")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Remove item 2" }));
    expect(screen.getByText("120")).toBeInTheDocument();
  });

  it("shows errors next to the field they belong to", () => {
    render(<FormRenderer schema={schema} answers={{ type: "theft" }} onChange={() => undefined} errors={{ police: "Police report number is required" }} />);
    const input = screen.getByLabelText(/Police report number/);
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByRole("alert")).toHaveTextContent("Police report number is required");
  });
});
