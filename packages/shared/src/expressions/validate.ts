import { ITEM_FIELD_OPERATORS, OPERATOR_SPECS } from "./operators";
import { EXPRESSION_LIMITS, isOperatorCall, isVarRef, type Expression } from "./types";

export interface ExpressionIssue {
  /** Location inside the expression, e.g. "args.1.args.0" */
  path: string;
  message: string;
}

export interface ExpressionReferences {
  /** Every variable read, e.g. ["claimAmount", "items"] */
  vars: string[];
  /** List-item fields read through aggregates, e.g. sum(items, "amount") */
  itemFields: Array<{ list: string; field: string }>;
}

const VAR_PATH = /^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)*$/;
const FORBIDDEN_SEGMENTS = new Set(["__proto__", "prototype", "constructor"]);

const isLiteral = (value: unknown) =>
  value === null || ["string", "number", "boolean"].includes(typeof value);

/**
 * Structural check run when a rule is saved: only known operators, correct
 * argument counts, plain literals and safe variable paths, within size limits.
 * After this passes, evaluation cannot fail on structure.
 */
export const validateExpression = (expression: unknown): ExpressionIssue[] => {
  const issues: ExpressionIssue[] = [];
  let nodes = 0;

  const walk = (node: unknown, path: string, depth: number) => {
    nodes += 1;
    const at = path || "(root)";

    if (depth > EXPRESSION_LIMITS.maxDepth) {
      issues.push({ path: at, message: `Nested deeper than ${EXPRESSION_LIMITS.maxDepth} levels` });
      return;
    }

    if (isLiteral(node)) {
      if (typeof node === "number" && !Number.isFinite(node)) {
        issues.push({ path: at, message: "Numbers must be finite" });
      }
      if (typeof node === "string" && node.length > EXPRESSION_LIMITS.maxStringLength) {
        issues.push({ path: at, message: "Text value is too long" });
      }
      return;
    }

    if (Array.isArray(node)) {
      if (node.length > EXPRESSION_LIMITS.maxListLength) {
        issues.push({ path: at, message: "List is too long" });
      }
      if (!node.every(isLiteral)) {
        issues.push({ path: at, message: "Lists may only contain plain values" });
      }
      return;
    }

    if (isVarRef(node)) {
      const segments = node.var.split(".");
      if (!VAR_PATH.test(node.var) || segments.some((s) => FORBIDDEN_SEGMENTS.has(s))) {
        issues.push({ path: at, message: `Invalid variable name "${node.var}"` });
      }
      return;
    }

    if (isOperatorCall(node)) {
      const extraKeys = Object.keys(node).filter((key) => key !== "op" && key !== "args");
      if (extraKeys.length) {
        issues.push({ path: at, message: `Unexpected properties: ${extraKeys.join(", ")}` });
      }

      const spec = Object.hasOwn(OPERATOR_SPECS, node.op) ? OPERATOR_SPECS[node.op] : undefined;
      if (!spec) {
        issues.push({ path: at, message: `Unknown operator "${node.op}"` });
      } else if (node.args.length < spec.minArgs || node.args.length > spec.maxArgs) {
        const expected =
          spec.maxArgs === Infinity
            ? `at least ${spec.minArgs}`
            : spec.minArgs === spec.maxArgs
              ? `${spec.minArgs}`
              : `${spec.minArgs}-${spec.maxArgs}`;
        issues.push({
          path: at,
          message: `"${node.op}" expects ${expected} argument(s), got ${node.args.length}`,
        });
      }

      if (ITEM_FIELD_OPERATORS.has(node.op) && node.args.length === 2 && typeof node.args[1] !== "string") {
        issues.push({ path: `${path ? `${path}.` : ""}args.1`, message: `"${node.op}" item field must be text` });
      }

      node.args.forEach((arg, i) => walk(arg, `${path ? `${path}.` : ""}args.${i}`, depth + 1));
      return;
    }

    issues.push({ path: at, message: "Not a valid expression" });
  };

  walk(expression, "", 0);

  if (nodes > EXPRESSION_LIMITS.maxNodes) {
    issues.push({ path: "(root)", message: `Expression is too large (over ${EXPRESSION_LIMITS.maxNodes} parts)` });
  }
  return issues;
};

/** Every variable an expression reads. Assumes validateExpression passed. */
export const collectReferences = (expression: Expression): ExpressionReferences => {
  const vars = new Set<string>();
  const itemFields: ExpressionReferences["itemFields"] = [];

  const walk = (node: Expression) => {
    if (isVarRef(node)) {
      vars.add(node.var);
      return;
    }
    if (!isOperatorCall(node)) return;

    if (ITEM_FIELD_OPERATORS.has(node.op) && isVarRef(node.args[0]) && typeof node.args[1] === "string") {
      itemFields.push({ list: node.args[0].var, field: node.args[1] });
    }
    node.args.forEach(walk);
  };

  walk(expression);
  return { vars: [...vars], itemFields };
};
