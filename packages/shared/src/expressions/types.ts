/**
 * Rules are data, not code. An expression is a JSON tree that the evaluator
 * walks with a fixed set of operators, so a rule written by an organization
 * admin can never execute arbitrary code on the server or in the browser.
 *
 *   { "op": ">", "args": [{ "var": "claimAmount" }, 50000] }
 */
export type Literal = string | number | boolean | null;

export interface VarRef {
  var: string;
}

export interface OperatorCall {
  op: string;
  args: Expression[];
}

export type Expression = Literal | Literal[] | VarRef | OperatorCall;

export const isVarRef = (value: unknown): value is VarRef =>
  typeof value === "object" &&
  value !== null &&
  !Array.isArray(value) &&
  Object.keys(value).length === 1 &&
  typeof (value as VarRef).var === "string";

export const isOperatorCall = (value: unknown): value is OperatorCall =>
  typeof value === "object" &&
  value !== null &&
  !Array.isArray(value) &&
  typeof (value as OperatorCall).op === "string" &&
  Array.isArray((value as OperatorCall).args);

export class ExpressionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ExpressionError";
  }
}

/** Limits that keep evaluation cheap and bounded, whatever an admin saves. */
export const EXPRESSION_LIMITS = {
  maxDepth: 32,
  maxNodes: 500,
  maxStringLength: 1000,
  maxListLength: 200,
} as const;
