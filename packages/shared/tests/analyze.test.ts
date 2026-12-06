import { describe, expect, it } from "vitest";
import { analyzeFormSchema, type FormField, type FormSchema, type SchemaIssue } from "../src";
import { op, v, vehicleClaimForm } from "./fixtures";

const form = (fields: FormField[], extra: Partial<FormSchema> = {}): FormSchema => ({
  sections: [{ key: "main", title: "Main", fields }],
  ...extra,
});

const issuesOf = (schema: unknown): SchemaIssue[] => analyzeFormSchema(schema).issues;
const codes = (schema: unknown) => issuesOf(schema).map((issue) => issue.code);

describe("analyzeFormSchema", () => {
  it("accepts a realistic form", () => {
    expect(issuesOf(vehicleClaimForm)).toEqual([]);
    expect(analyzeFormSchema(vehicleClaimForm).valid).toBe(true);
  });

  it("rejects structurally invalid definitions", () => {
    const result = analyzeFormSchema({ sections: [{ key: "s", title: "S", fields: [{ key: "x", label: "X", type: "slider" }] }] });
    expect(result.valid).toBe(false);
    expect(result.issues[0]).toMatchObject({ code: "INVALID_STRUCTURE", path: "sections.0.fields.0.type" });
  });

  it("rejects reserved and malformed keys", () => {
    expect(codes(form([{ key: "__proto__", label: "X", type: "text" }]))).toContain("INVALID_STRUCTURE");
    expect(codes(form([{ key: "has space", label: "X", type: "text" }]))).toContain("INVALID_STRUCTURE");
  });

  it("requires keys to be unique across the whole form, including groups", () => {
    const issues = issuesOf(
      form([
        { key: "amount", label: "Amount", type: "number" },
        { key: "items", label: "Items", type: "group", fields: [{ key: "amount", label: "Amount", type: "number" }] },
      ]),
    );
    expect(issues).toEqual([
      { path: "sections.0.fields.1.fields.0.key", code: "DUPLICATE_KEY", message: 'Field key "amount" is used more than once' },
    ]);
  });

  it("reports invalid expressions with their exact location", () => {
    const issues = issuesOf(form([{ key: "a", label: "A", type: "text", visibleWhen: op("and", op("eval", "x")) }]));
    expect(issues).toEqual([
      { path: "sections.0.fields.0.visibleWhen.args.0", code: "INVALID_EXPRESSION", message: 'Unknown operator "eval"' },
    ]);
  });

  it("rejects references to fields that do not exist", () => {
    const issues = issuesOf(form([{ key: "a", label: "A", type: "text", visibleWhen: op("==", v("ghost"), 1) }]));
    expect(issues[0]).toMatchObject({ code: "UNKNOWN_FIELD", message: 'References unknown field "ghost"' });
  });

  it("does not let top-level logic read a single row's field", () => {
    const issues = issuesOf(
      form([
        { key: "items", label: "Items", type: "group", fields: [{ key: "cost", label: "Cost", type: "number" }] },
        { key: "big", label: "Big", type: "text", visibleWhen: op(">", v("cost"), 10) },
      ]),
    );
    expect(issues[0].code).toBe("INVALID_SCOPE");
    expect(issues[0].message).toContain('sum(items, "cost")');
  });

  it("allows aggregates over a group and row fields reading top-level fields", () => {
    const schema = form([
      { key: "limit", label: "Limit", type: "number" },
      {
        key: "items",
        label: "Items",
        type: "group",
        fields: [
          { key: "cost", label: "Cost", type: "number", rules: [{ assert: op("<=", v("cost"), v("limit")), message: "Too much" }] },
        ],
      },
      { key: "total", label: "Total", type: "number", calculate: op("sum", v("items"), "cost") },
    ]);
    expect(issuesOf(schema)).toEqual([]);
  });

  it("checks aggregate targets", () => {
    const schema = form([
      { key: "name", label: "Name", type: "text" },
      { key: "items", label: "Items", type: "group", fields: [{ key: "cost", label: "Cost", type: "number" }] },
      { key: "t1", label: "T1", type: "number", calculate: op("sum", v("name"), "cost") },
      { key: "t2", label: "T2", type: "number", calculate: op("sum", v("items"), "price") },
    ]);
    expect(issuesOf(schema).map((i) => i.message)).toEqual([
      '"name" is not a repeatable group',
      'Group "items" has no field "price"',
    ]);
  });

  describe("circular dependencies", () => {
    it("detects calculated fields that depend on each other", () => {
      const issues = issuesOf(
        form([
          { key: "subtotal", label: "Subtotal", type: "number", calculate: op("-", v("total"), v("tax")) },
          { key: "tax", label: "Tax", type: "number", calculate: op("*", v("subtotal"), 0.1) },
          { key: "total", label: "Total", type: "number", calculate: op("+", v("subtotal"), v("tax")) },
        ]),
      );
      expect(issues.length).toBeGreaterThan(0);
      expect(issues.every((i) => i.code === "CIRCULAR_DEPENDENCY")).toBe(true);
      expect(issues[0].message).toBe("Circular dependency: subtotal → total → subtotal");
      expect(issues[0].fields?.sort()).toEqual(["subtotal", "total"]);
    });

    it("detects a field that calculates from itself", () => {
      const issues = issuesOf(form([{ key: "n", label: "N", type: "number", calculate: op("+", v("n"), 1) }]));
      expect(issues[0].message).toBe("Circular dependency: n → n");
    });

    it("detects fields whose visibility depends on each other", () => {
      const issues = issuesOf(
        form([
          { key: "a", label: "A", type: "text", visibleWhen: op("isEmpty", v("b")) },
          { key: "b", label: "B", type: "text", visibleWhen: op("isEmpty", v("a")) },
        ]),
      );
      expect(issues[0]).toMatchObject({ code: "CIRCULAR_DEPENDENCY", message: "Circular dependency: a → b → a" });
    });

    it("detects a section controlled by its own field", () => {
      const issues = issuesOf({
        sections: [
          { key: "extra", title: "Extra", visibleWhen: op("==", v("toggle"), true), fields: [{ key: "toggle", label: "T", type: "checkbox" }] },
        ],
      });
      expect(issues[0].message).toBe('Circular dependency: section "extra" → toggle → section "extra"');
    });

    it("detects loops through a repeatable group", () => {
      const issues = issuesOf(
        form([
          {
            key: "items",
            label: "Items",
            type: "group",
            fields: [{ key: "cost", label: "Cost", type: "number", visibleWhen: op("<", v("total"), 100) }],
          },
          { key: "total", label: "Total", type: "number", calculate: op("sum", v("items"), "cost") },
        ]),
      );
      expect(issues.map((i) => i.code)).toContain("CIRCULAR_DEPENDENCY");
    });

    it("does not flag ordinary chains or groups whose rows depend on the group", () => {
      const schema = form([
        { key: "type", label: "Type", type: "select", options: [{ value: "a", label: "A" }] },
        { key: "base", label: "Base", type: "number", visibleWhen: op("==", v("type"), "a") },
        { key: "doubled", label: "Doubled", type: "number", calculate: op("*", v("base"), 2) },
        { key: "note", label: "Note", type: "text", visibleWhen: op(">", v("doubled"), 10), requiredWhen: op(">", v("doubled"), 100) },
        {
          key: "items",
          label: "Items",
          type: "group",
          visibleWhen: op("==", v("type"), "a"),
          fields: [
            { key: "qty", label: "Qty", type: "number" },
            { key: "lineTotal", label: "Line", type: "number", calculate: op("*", v("qty"), v("base")) },
          ],
        },
        { key: "grand", label: "Grand", type: "number", calculate: op("sum", v("items"), "lineTotal") },
      ]);
      expect(issuesOf(schema)).toEqual([]);
    });
  });

  it("checks value ranges, options and regex safety", () => {
    const issues = issuesOf(
      form([
        { key: "n", label: "N", type: "number", min: 10, max: 1 },
        { key: "t", label: "T", type: "text", minLength: 5, maxLength: 2 },
        { key: "d", label: "D", type: "date", minDate: "2026-02-01", maxDate: "2026-01-01" },
        { key: "s", label: "S", type: "select", options: [{ value: "x", label: "X" }, { value: "x", label: "Y" }] },
        { key: "p", label: "P", type: "text", pattern: "^(a+)+$" },
        { key: "q", label: "Q", type: "text", pattern: "([unclosed" },
      ]),
    );
    expect(issues.map((i) => i.code)).toEqual([
      "INVALID_RANGE",
      "INVALID_RANGE",
      "INVALID_RANGE",
      "DUPLICATE_OPTION",
      "UNSAFE_PATTERN",
      "UNSAFE_PATTERN",
    ]);
  });

  it("checks form-level rules", () => {
    const issues = issuesOf(form([{ key: "a", label: "A", type: "number" }], { rules: [{ assert: op(">", v("zzz"), 1), message: "x" }] }));
    expect(issues[0]).toMatchObject({ path: "rules.0.assert", code: "UNKNOWN_FIELD" });
  });
});
