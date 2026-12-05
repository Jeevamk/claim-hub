import { addDays, daysBetween, isIsoDate, toIsoDate } from "../dates";

/**
 * Operator semantics are deliberately forgiving at runtime: a missing or
 * wrongly-typed value yields null/false instead of throwing, because users fill
 * forms incrementally and a half-filled form must still render. Structural
 * mistakes (unknown operator, wrong arity) are caught when the rule is saved.
 */
export interface EvalEnv {
  now: Date;
}

interface OperatorSpec {
  minArgs: number;
  maxArgs: number; // Infinity = variadic
  /** Lazy operators receive unevaluated thunks (for short-circuiting). */
  lazy?: boolean;
  description: string;
}

export const isFiniteNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

export const isEmptyValue = (value: unknown): boolean =>
  value === null ||
  value === undefined ||
  (typeof value === "string" && value.trim() === "") ||
  (Array.isArray(value) && value.length === 0);

/** Condition truthiness: empty values, false and 0 are false. */
export const isTruthy = (value: unknown): boolean => {
  if (value === false || value === 0) return false;
  return !isEmptyValue(value);
};

const numbersOrNull = (values: unknown[]): number[] | null =>
  values.every(isFiniteNumber) ? (values as number[]) : null;

const compare = (a: unknown, b: unknown, test: (x: number | string, y: number | string) => boolean) => {
  if (isFiniteNumber(a) && isFiniteNumber(b)) return test(a, b);
  // Strings (including ISO dates) compare lexicographically
  if (typeof a === "string" && typeof b === "string") return test(a, b);
  return false;
};

const finite = (value: number): number | null => (Number.isFinite(value) ? value : null);

export const OPERATOR_SPECS: Record<string, OperatorSpec> = {
  // Logic
  and: { minArgs: 1, maxArgs: Infinity, lazy: true, description: "All conditions are true" },
  or: { minArgs: 1, maxArgs: Infinity, lazy: true, description: "Any condition is true" },
  not: { minArgs: 1, maxArgs: 1, description: "Negates a condition" },
  if: { minArgs: 3, maxArgs: 3, lazy: true, description: "if(condition, then, else)" },

  // Comparison
  "==": { minArgs: 2, maxArgs: 2, description: "Equal" },
  "!=": { minArgs: 2, maxArgs: 2, description: "Not equal" },
  ">": { minArgs: 2, maxArgs: 2, description: "Greater than" },
  ">=": { minArgs: 2, maxArgs: 2, description: "Greater than or equal" },
  "<": { minArgs: 2, maxArgs: 2, description: "Less than" },
  "<=": { minArgs: 2, maxArgs: 2, description: "Less than or equal" },

  // Arithmetic
  "+": { minArgs: 1, maxArgs: Infinity, description: "Sum of numbers" },
  "-": { minArgs: 1, maxArgs: 2, description: "Subtract (or negate)" },
  "*": { minArgs: 2, maxArgs: Infinity, description: "Multiply" },
  "/": { minArgs: 2, maxArgs: 2, description: "Divide (null when dividing by zero)" },
  "%": { minArgs: 2, maxArgs: 2, description: "Remainder" },
  min: { minArgs: 1, maxArgs: Infinity, description: "Smallest number" },
  max: { minArgs: 1, maxArgs: Infinity, description: "Largest number" },
  abs: { minArgs: 1, maxArgs: 1, description: "Absolute value" },
  round: { minArgs: 1, maxArgs: 2, description: "round(number, decimals = 0)" },

  // Values and collections
  in: { minArgs: 2, maxArgs: 2, description: "in(value, list): value is one of the list" },
  contains: { minArgs: 2, maxArgs: 2, description: "contains(listOrText, value)" },
  isEmpty: { minArgs: 1, maxArgs: 1, description: "Value is empty" },
  count: { minArgs: 1, maxArgs: 1, description: "Number of items in a list" },
  sum: { minArgs: 1, maxArgs: 2, description: "sum(list, itemField?): total of numbers" },
  concat: { minArgs: 1, maxArgs: Infinity, description: "Join values into text" },

  // Dates (ISO "YYYY-MM-DD")
  today: { minArgs: 0, maxArgs: 0, description: "Today's date" },
  daysBetween: { minArgs: 2, maxArgs: 2, description: "daysBetween(from, to) in whole days" },
  addDays: { minArgs: 2, maxArgs: 2, description: "addDays(date, days)" },
};

/** Operators whose second argument names a field inside list items (static analysis uses this). */
export const ITEM_FIELD_OPERATORS = new Set(["sum"]);

type Thunk = () => unknown;

export const applyLazyOperator = (op: string, args: Thunk[]): unknown => {
  switch (op) {
    case "and":
      return args.every((arg) => isTruthy(arg()));
    case "or":
      return args.some((arg) => isTruthy(arg()));
    case "if":
      return isTruthy(args[0]()) ? args[1]() : args[2]();
    default:
      throw new Error(`Not a lazy operator: ${op}`);
  }
};

export const applyOperator = (op: string, args: unknown[], env: EvalEnv): unknown => {
  switch (op) {
    case "not":
      return !isTruthy(args[0]);

    case "==":
      return args[0] === args[1];
    case "!=":
      return args[0] !== args[1];
    case ">":
      return compare(args[0], args[1], (a, b) => a > b);
    case ">=":
      return compare(args[0], args[1], (a, b) => a >= b);
    case "<":
      return compare(args[0], args[1], (a, b) => a < b);
    case "<=":
      return compare(args[0], args[1], (a, b) => a <= b);

    case "+": {
      const nums = numbersOrNull(args);
      return nums ? finite(nums.reduce((a, b) => a + b, 0)) : null;
    }
    case "-": {
      const nums = numbersOrNull(args);
      if (!nums) return null;
      return nums.length === 1 ? -nums[0] : finite(nums[0] - nums[1]);
    }
    case "*": {
      const nums = numbersOrNull(args);
      return nums ? finite(nums.reduce((a, b) => a * b, 1)) : null;
    }
    case "/": {
      const nums = numbersOrNull(args);
      return nums && nums[1] !== 0 ? finite(nums[0] / nums[1]) : null;
    }
    case "%": {
      const nums = numbersOrNull(args);
      return nums && nums[1] !== 0 ? finite(nums[0] % nums[1]) : null;
    }
    case "min": {
      const nums = numbersOrNull(args);
      return nums ? Math.min(...nums) : null;
    }
    case "max": {
      const nums = numbersOrNull(args);
      return nums ? Math.max(...nums) : null;
    }
    case "abs":
      return isFiniteNumber(args[0]) ? Math.abs(args[0]) : null;
    case "round": {
      const [value, digits = 0] = args;
      if (!isFiniteNumber(value) || !isFiniteNumber(digits)) return null;
      const factor = 10 ** Math.min(Math.max(Math.trunc(digits), 0), 10);
      return Math.round(value * factor) / factor;
    }

    case "in":
      return Array.isArray(args[1]) && args[1].includes(args[0]);
    case "contains": {
      const [haystack, needle] = args;
      if (Array.isArray(haystack)) return haystack.includes(needle);
      if (typeof haystack === "string" && typeof needle === "string") return haystack.includes(needle);
      return false;
    }
    case "isEmpty":
      return isEmptyValue(args[0]);
    case "count":
      return Array.isArray(args[0]) ? args[0].length : 0;
    case "sum": {
      const [list, itemField] = args;
      if (!Array.isArray(list)) return 0;
      const values =
        typeof itemField === "string"
          ? list.map((item) =>
              typeof item === "object" && item !== null && Object.hasOwn(item, itemField)
                ? (item as Record<string, unknown>)[itemField]
                : null,
            )
          : list;
      // Blank rows are ignored rather than making the whole total unknown
      return finite(values.filter(isFiniteNumber).reduce((a, b) => a + b, 0));
    }
    case "concat":
      return args.map((value) => (value === null || value === undefined ? "" : String(value))).join("");

    case "today":
      return toIsoDate(env.now);
    case "daysBetween":
      return isIsoDate(args[0]) && isIsoDate(args[1]) ? daysBetween(args[0], args[1]) : null;
    case "addDays":
      return isIsoDate(args[0]) && isFiniteNumber(args[1]) ? addDays(args[0], Math.trunc(args[1])) : null;

    default:
      throw new Error(`Unknown operator: ${op}`);
  }
};
