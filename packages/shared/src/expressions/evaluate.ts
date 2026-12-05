import { applyLazyOperator, applyOperator, OPERATOR_SPECS, type EvalEnv } from "./operators";
import { EXPRESSION_LIMITS, ExpressionError, isOperatorCall, isVarRef, type Expression } from "./types";

/** Looks up a variable. Returning undefined means "no value" (treated as null). */
export type Resolver = (path: string) => unknown;

export interface EvaluateOptions {
  /** Clock for today(); injected so results are deterministic. */
  now?: Date;
}

const FORBIDDEN_SEGMENTS = new Set(["__proto__", "prototype", "constructor"]);

/**
 * Resolver over a plain object, e.g. { claim: { amount: 100 } } with "claim.amount".
 * Only own properties are visible, so a path can never reach Object.prototype.
 */
export const objectResolver =
  (context: Record<string, unknown>): Resolver =>
  (path) => {
    let current: unknown = context;
    for (const segment of path.split(".")) {
      if (FORBIDDEN_SEGMENTS.has(segment)) return undefined;
      if (typeof current !== "object" || current === null || !Object.hasOwn(current, segment)) {
        return undefined;
      }
      current = (current as Record<string, unknown>)[segment];
    }
    return current;
  };

const normalize = (value: unknown): unknown => (value === undefined ? null : value);

export const evaluateExpression = (
  expression: Expression,
  resolve: Resolver | Record<string, unknown>,
  options: EvaluateOptions = {},
): unknown => {
  const resolver = typeof resolve === "function" ? resolve : objectResolver(resolve);
  const env: EvalEnv = { now: options.now ?? new Date() };

  const walk = (node: Expression, depth: number): unknown => {
    if (depth > EXPRESSION_LIMITS.maxDepth) {
      throw new ExpressionError(`Expression is nested deeper than ${EXPRESSION_LIMITS.maxDepth} levels`);
    }

    if (node === null || typeof node !== "object") return node;
    if (Array.isArray(node)) return node;
    if (isVarRef(node)) return normalize(resolver(node.var));

    if (isOperatorCall(node)) {
      const spec = Object.hasOwn(OPERATOR_SPECS, node.op) ? OPERATOR_SPECS[node.op] : undefined;
      if (!spec) throw new ExpressionError(`Unknown operator "${node.op}"`);
      if (node.args.length < spec.minArgs || node.args.length > spec.maxArgs) {
        throw new ExpressionError(`Operator "${node.op}" received ${node.args.length} arguments`);
      }

      if (spec.lazy) {
        return applyLazyOperator(
          node.op,
          node.args.map((arg) => () => walk(arg, depth + 1)),
        );
      }
      return applyOperator(
        node.op,
        node.args.map((arg) => walk(arg, depth + 1)),
        env,
      );
    }

    throw new ExpressionError("Invalid expression node");
  };

  return walk(expression, 0);
};
