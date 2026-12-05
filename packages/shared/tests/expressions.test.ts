import { describe, expect, it } from "vitest";
import {
  collectReferences,
  evaluateExpression,
  ExpressionError,
  validateExpression,
  type Expression,
} from "../src";

const now = new Date("2026-03-15T10:00:00Z");
const run = (expression: Expression, context: Record<string, unknown> = {}) =>
  evaluateExpression(expression, context, { now });

const op = (name: string, ...args: Expression[]): Expression => ({ op: name, args });
const v = (name: string): Expression => ({ var: name });

describe("evaluateExpression", () => {
  it("compares numbers and ISO dates", () => {
    expect(run(op(">", v("amount"), 50000), { amount: 75000 })).toBe(true);
    expect(run(op("<=", v("amount"), 50000), { amount: 75000 })).toBe(false);
    expect(run(op("<", "2026-01-31", "2026-02-01"))).toBe(true);
  });

  it("never coerces types: '5' is not 5", () => {
    expect(run(op("==", "5", 5))).toBe(false);
    expect(run(op(">", "10", 9))).toBe(false);
  });

  it("treats missing values as null instead of throwing", () => {
    expect(run(op(">", v("missing"), 10))).toBe(false);
    expect(run(op("+", v("missing"), 10))).toBeNull();
    expect(run(op("==", v("missing"), null))).toBe(true);
  });

  it("does arithmetic and returns null on division by zero", () => {
    expect(run(op("+", 1, 2, 3))).toBe(6);
    expect(run(op("-", 10, 4))).toBe(6);
    expect(run(op("-", 4))).toBe(-4);
    expect(run(op("*", 2, 3, 4))).toBe(24);
    expect(run(op("/", 10, 4))).toBe(2.5);
    expect(run(op("/", 10, 0))).toBeNull();
    expect(run(op("%", 10, 0))).toBeNull();
    expect(run(op("round", 2.345, 2))).toBe(2.35);
    expect(run(op("min", 3, 1, 2))).toBe(1);
    expect(run(op("abs", -7))).toBe(7);
  });

  it("short-circuits and / or / if", () => {
    // The right-hand side would throw if evaluated
    const boom = op("nope");
    expect(run(op("and", false, boom))).toBe(false);
    expect(run(op("or", true, boom))).toBe(true);
    expect(run(op("if", true, "yes", boom))).toBe("yes");
  });

  it("supports lists, membership and emptiness", () => {
    expect(run(op("in", v("type"), ["theft", "fire"]), { type: "fire" })).toBe(true);
    expect(run(op("contains", v("tags"), "urgent"), { tags: ["urgent"] })).toBe(true);
    expect(run(op("contains", "hello world", "world"))).toBe(true);
    expect(run(op("isEmpty", v("note")), { note: "   " })).toBe(true);
    expect(run(op("count", v("items")), { items: [1, 2, 3] })).toBe(3);
  });

  it("sums list items, skipping blanks", () => {
    const items = [{ amount: 100 }, { amount: 250.5 }, {}, { amount: "oops" }];
    expect(run(op("sum", v("items"), "amount"), { items })).toBe(350.5);
    expect(run(op("sum", [1, 2, 3]))).toBe(6);
  });

  it("works with dates relative to an injected clock", () => {
    expect(run(op("today"))).toBe("2026-03-15");
    expect(run(op("daysBetween", "2026-03-01", op("today")))).toBe(14);
    expect(run(op("addDays", "2026-02-27", 2))).toBe("2026-03-01");
    expect(run(op("daysBetween", "not-a-date", "2026-03-01"))).toBeNull();
  });

  it("concatenates text", () => {
    expect(run(op("concat", v("first"), " ", v("last")), { first: "Ada", last: null })).toBe("Ada ");
  });

  it("reads nested paths from a context object", () => {
    expect(run(v("claim.amount"), { claim: { amount: 42 } })).toBe(42);
  });

  it("cannot reach the prototype chain", () => {
    expect(run(v("toString"))).toBeNull();
    expect(run(v("constructor.name"), {})).toBeNull();
    expect(run(v("a.__proto__"), { a: {} })).toBeNull();
  });

  it("treats code-looking strings as plain data", () => {
    expect(run("process.exit(1)")).toBe("process.exit(1)");
    expect(run(op("concat", "require('fs')"))).toBe("require('fs')");
  });

  it("throws on unknown operators and runaway nesting", () => {
    expect(() => run(op("eval", "1+1"))).toThrow(ExpressionError);
    expect(() => run(op("__proto__"))).toThrow(ExpressionError);

    let deep: Expression = 1;
    for (let i = 0; i < 40; i++) deep = op("not", deep);
    expect(() => run(deep)).toThrow(/nested deeper/);
  });
});

describe("validateExpression", () => {
  it("accepts a well-formed rule", () => {
    expect(validateExpression(op("and", op(">", v("amount"), 1000), op("in", v("type"), ["a", "b"])))).toEqual([]);
  });

  it("reports unknown operators and wrong argument counts with their location", () => {
    const issues = validateExpression(op("and", op("exec", 1), op(">", 1)));
    expect(issues).toEqual([
      { path: "args.0", message: 'Unknown operator "exec"' },
      { path: "args.1", message: '">" expects 2 argument(s), got 1' },
    ]);
  });

  it("rejects objects that are neither variables nor operators", () => {
    expect(validateExpression({ $where: "sleep(1000)" })).toHaveLength(1);
    expect(validateExpression([1, { var: "x" }])[0].message).toMatch(/plain values/);
    expect(validateExpression({ op: ">", args: [1, 2], extra: true })[0].message).toMatch(/Unexpected/);
  });

  it("rejects unsafe variable names", () => {
    for (const name of ["__proto__", "a.constructor", "1abc", "a..b", "a b"]) {
      expect(validateExpression({ var: name })).toHaveLength(1);
    }
  });

  it("enforces size limits", () => {
    let deep: Expression = 1;
    for (let i = 0; i < 40; i++) deep = op("not", deep);
    expect(validateExpression(deep).some((i) => /deeper/.test(i.message))).toBe(true);

    const wide = op("+", ...Array.from({ length: 600 }, () => 1));
    expect(validateExpression(wide).some((i) => /too large/.test(i.message))).toBe(true);
  });

  it("rejects non-finite numbers", () => {
    expect(validateExpression(Infinity)).toHaveLength(1);
  });
});

describe("collectReferences", () => {
  it("lists variables and list-item fields", () => {
    const refs = collectReferences(op("+", v("towing"), op("sum", v("items"), "amount")));
    expect(refs.vars.sort()).toEqual(["items", "towing"]);
    expect(refs.itemFields).toEqual([{ list: "items", field: "amount" }]);
  });
});
