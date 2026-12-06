import type { Expression } from "@claimhub/shared";

/**
 * Translation between the builder's simple editors and rule expressions.
 * Simple shapes (field / operator / value rows, "sum of these fields") are
 * edited with dropdowns; anything else falls back to the JSON editor, so no
 * expression is ever lost or silently rewritten.
 */

const op = (name: string, ...args: Expression[]): Expression => ({ op: name, args });
const v = (key: string): Expression => ({ var: key });
const isObj = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);
const varName = (x: unknown) => (isObj(x) && typeof x.var === "string" ? x.var : null);
const isOp = (x: unknown, name?: string): x is { op: string; args: unknown[] } =>
  isObj(x) && typeof x.op === "string" && Array.isArray(x.args) && (name === undefined || x.op === name);

/* ------------------------------- conditions ------------------------------- */

export const COMPARATORS = [
  { value: "==", label: "is" },
  { value: "!=", label: "is not" },
  { value: ">", label: "is greater than" },
  { value: ">=", label: "is at least" },
  { value: "<", label: "is less than" },
  { value: "<=", label: "is at most" },
  { value: "contains", label: "includes" },
  { value: "isEmpty", label: "is empty" },
  { value: "notEmpty", label: "is not empty" },
] as const;
export type Comparator = (typeof COMPARATORS)[number]["value"];
export const NO_VALUE: Comparator[] = ["isEmpty", "notEmpty"];

export interface ConditionRow {
  field: string;
  comparator: Comparator;
  value: string | number | boolean | null;
  /** Compare with another field instead of a fixed value ("trip end >= trip start") */
  valueField?: string;
}

export interface SimpleCondition {
  join: "and" | "or";
  rows: ConditionRow[];
}

const rowToExpression = (row: ConditionRow): Expression => {
  if (row.comparator === "isEmpty") return op("isEmpty", v(row.field));
  if (row.comparator === "notEmpty") return op("not", op("isEmpty", v(row.field)));
  return op(row.comparator, v(row.field), row.valueField ? v(row.valueField) : (row.value as Expression));
};

export const conditionToExpression = (condition: SimpleCondition): Expression | undefined => {
  const rows = condition.rows.filter((row) => row.field);
  if (!rows.length) return undefined;
  return rows.length === 1 ? rowToExpression(rows[0]) : op(condition.join, ...rows.map(rowToExpression));
};

const parseRow = (expression: unknown): ConditionRow | null => {
  if (isOp(expression, "isEmpty") && varName(expression.args[0])) return { field: varName(expression.args[0])!, comparator: "isEmpty", value: null };
  if (isOp(expression, "not") && isOp(expression.args[0], "isEmpty")) {
    const field = varName((expression.args[0] as { args: unknown[] }).args[0]);
    return field ? { field, comparator: "notEmpty", value: null } : null;
  }
  if (isOp(expression) && expression.args.length === 2 && COMPARATORS.some((c) => c.value === expression.op)) {
    const field = varName(expression.args[0]);
    const value = expression.args[1];
    const otherField = varName(value);
    if (field && otherField) return { field, comparator: expression.op as Comparator, value: null, valueField: otherField };
    if (field && (value === null || ["string", "number", "boolean"].includes(typeof value))) {
      return { field, comparator: expression.op as Comparator, value: value as ConditionRow["value"] };
    }
  }
  return null;
};

/** null = too complex for the simple editor (use JSON). */
export const parseCondition = (expression: Expression | undefined): SimpleCondition | null => {
  if (expression === undefined) return { join: "and", rows: [] };
  const single = parseRow(expression);
  if (single) return { join: "and", rows: [single] };
  if (isOp(expression, "and") || isOp(expression, "or")) {
    const rows = expression.args.map(parseRow);
    if (rows.every(Boolean)) return { join: expression.op as "and" | "or", rows: rows as ConditionRow[] };
  }
  return null;
};

/* ------------------------------ calculations ------------------------------ */

export type Calculation =
  | { kind: "add"; fields: string[] }
  | { kind: "subtract"; a: string; b: string }
  | { kind: "multiply"; a: string; b: string }
  | { kind: "groupSum"; group: string; column: string }
  | { kind: "daysBetween"; from: string; to: string };

/** Empty optional inputs count as 0, so one blank field does not blank the total. */
const orZero = (key: string) => op("if", op("isEmpty", v(key)), 0, v(key));
const unwrapOrZero = (x: unknown) => {
  const direct = varName(x);
  if (direct) return direct;
  if (isOp(x, "if") && isOp(x.args[0], "isEmpty") && x.args[1] === 0) return varName(x.args[2]);
  return null;
};

export const calculationToExpression = (calc: Calculation): Expression | undefined => {
  switch (calc.kind) {
    case "add":
      return calc.fields.length ? op("+", ...calc.fields.map(orZero)) : undefined;
    case "subtract":
      return calc.a && calc.b ? op("-", v(calc.a), orZero(calc.b)) : undefined;
    case "multiply":
      return calc.a && calc.b ? op("*", v(calc.a), v(calc.b)) : undefined;
    case "groupSum":
      return calc.group && calc.column ? op("sum", v(calc.group), calc.column) : undefined;
    case "daysBetween":
      return calc.from && calc.to ? op("daysBetween", v(calc.from), v(calc.to)) : undefined;
  }
};

/** null = too complex for the simple editor. */
export const parseCalculation = (expression: Expression | undefined): Calculation | null => {
  if (expression === undefined) return null;
  if (isOp(expression, "+")) {
    const fields = expression.args.map(unwrapOrZero);
    if (fields.every(Boolean)) return { kind: "add", fields: fields as string[] };
  }
  if (isOp(expression, "-") && expression.args.length === 2) {
    const [a, b] = [unwrapOrZero(expression.args[0]), unwrapOrZero(expression.args[1])];
    if (a && b) return { kind: "subtract", a, b };
  }
  if (isOp(expression, "*") && expression.args.length === 2) {
    const [a, b] = [varName(expression.args[0]), varName(expression.args[1])];
    if (a && b) return { kind: "multiply", a, b };
  }
  if (isOp(expression, "sum") && varName(expression.args[0]) && typeof expression.args[1] === "string") {
    return { kind: "groupSum", group: varName(expression.args[0])!, column: expression.args[1] };
  }
  if (isOp(expression, "daysBetween") && varName(expression.args[0]) && varName(expression.args[1])) {
    return { kind: "daysBetween", from: varName(expression.args[0])!, to: varName(expression.args[1])! };
  }
  return null;
};
