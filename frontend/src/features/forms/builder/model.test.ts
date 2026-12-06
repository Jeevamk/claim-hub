import { describe, expect, it } from "vitest";
import { analyzeFormSchema, FIELD_TYPES, type FormSchema } from "@claimhub/shared";
import { calculationToExpression, conditionToExpression, parseCalculation, parseCondition } from "./expressions";
import { allKeys, createField, duplicateField, issueTargets, keyFromLabel, moveField, nudgeField, renameKey, setFieldProp } from "./model";

const op = (name: string, ...args: unknown[]) => ({ op: name, args }) as never;
const v = (name: string) => ({ var: name }) as never;

const schema = (): FormSchema => ({
  sections: [
    {
      key: "a",
      title: "A",
      fields: [
        { key: "repair", label: "Repair", type: "number" },
        { key: "towing", label: "Towing", type: "number" },
        { key: "total", label: "Total", type: "number", calculate: op("+", v("repair"), v("towing")) },
      ],
    },
    { key: "b", title: "B", fields: [] },
  ],
});

describe("builder model", () => {
  it("makes readable, unique keys from labels", () => {
    expect(keyFromLabel("Repair estimate", new Set())).toBe("repairEstimate");
    expect(keyFromLabel("Repair estimate", new Set(["repairEstimate"]))).toBe("repairEstimate2");
    expect(keyFromLabel("2nd driver", new Set())).toBe("f2ndDriver");
    expect(createField("number", allKeys(schema())).key).toBe("newNumber");
  });

  it("creates new fields of every type that the server's analyzer accepts", () => {
    let form: FormSchema = { sections: [{ key: "s", title: "S", fields: [] }] };
    for (const type of FIELD_TYPES) {
      form = { sections: [{ ...form.sections[0], fields: [...form.sections[0].fields, createField(type, allKeys(form))] }] };
    }
    expect(analyzeFormSchema(form)).toMatchObject({ valid: true });
  });

  it("moves fields within and between sections", () => {
    const down = moveField(schema(), "repair", "a", 2);
    expect(down.sections[0].fields.map((f) => f.key)).toEqual(["towing", "total", "repair"]);
    const across = moveField(schema(), "towing", "b", 0);
    expect(across.sections[1].fields.map((f) => f.key)).toEqual(["towing"]);
    expect(nudgeField(schema(), "towing", -1).sections[0].fields[0].key).toBe("towing");
  });

  it("renames a key everywhere it is used, so rules keep working", () => {
    const renamed = renameKey(schema(), "repair", "repairCost");
    expect(renamed.sections[0].fields[0].key).toBe("repairCost");
    expect(renamed.sections[0].fields[2]).toMatchObject({ calculate: op("+", v("repairCost"), v("towing")) });
    expect(analyzeFormSchema(renamed).valid).toBe(true);
  });

  it("drops empty settings instead of storing blanks", () => {
    const withHelp = setFieldProp(schema(), "repair", "helpText", "From the garage");
    expect(withHelp.sections[0].fields[0]).toMatchObject({ helpText: "From the garage" });
    expect(setFieldProp(withHelp, "repair", "helpText", "").sections[0].fields[0]).not.toHaveProperty("helpText");
    // A required property is kept (empty) so the editor stays controlled and the analyzer can flag it
    const cleared = setFieldProp(schema(), "repair", "label", "");
    expect(cleared.sections[0].fields[0]).toHaveProperty("label", "");
    expect(analyzeFormSchema(cleared).valid).toBe(false);
  });

  it("duplicates a field with a fresh key", () => {
    const copy = duplicateField(schema(), "repair").sections[0].fields[1];
    expect(copy).toMatchObject({ label: "Repair (copy)", type: "number" });
    expect(copy.key).not.toBe("repair");
  });

  it("points analyzer problems at the fields involved, circular dependencies included", () => {
    const looped = setFieldProp(schema(), "repair", "calculate", op("+", v("total"), 1));
    const issues = analyzeFormSchema(looped).issues;
    const cycle = issues.find((i) => i.code === "CIRCULAR_DEPENDENCY")!;
    expect(issueTargets(looped, cycle).sort()).toEqual(["repair", "total"]);

    const unknown = setFieldProp(schema(), "towing", "visibleWhen", op("==", v("nope"), 1));
    const issue = analyzeFormSchema(unknown).issues[0];
    expect(issueTargets(unknown, issue)).toEqual(["towing"]);
  });
});

describe("builder expressions", () => {
  it("turns condition rows into expressions and back", () => {
    const condition = { join: "or" as const, rows: [{ field: "type", comparator: "==" as const, value: "theft" }, { field: "notes", comparator: "isEmpty" as const, value: null }] };
    const expression = conditionToExpression(condition);
    expect(expression).toEqual(op("or", op("==", v("type"), "theft"), op("isEmpty", v("notes"))));
    expect(parseCondition(expression)).toEqual(condition);
  });

  it("compares a field with another field, as validation rules need", () => {
    const condition = { join: "and" as const, rows: [{ field: "tripEnd", comparator: ">=" as const, value: null, valueField: "tripStart" }] };
    const expression = conditionToExpression(condition);
    expect(expression).toEqual(op(">=", v("tripEnd"), v("tripStart")));
    expect(parseCondition(expression)).toEqual(condition);
  });

  it("leaves complex conditions to the JSON editor", () => {
    expect(parseCondition(op("and", op(">", op("+", v("a"), v("b")), 10)))).toBeNull();
  });

  it("round-trips the common calculations, treating blank inputs as zero when adding", () => {
    const add = calculationToExpression({ kind: "add", fields: ["repair", "towing"] });
    expect(parseCalculation(add)).toEqual({ kind: "add", fields: ["repair", "towing"] });
    expect(parseCalculation(op("sum", v("items"), "cost"))).toEqual({ kind: "groupSum", group: "items", column: "cost" });
    expect(parseCalculation(op("daysBetween", v("start"), v("end")))).toEqual({ kind: "daysBetween", from: "start", to: "end" });
    expect(parseCalculation(op("round", v("x"), 2))).toBeNull();
  });
});
