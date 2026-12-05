import { isIsoDate, toIsoDate } from "../dates";
import { evaluateExpression, type Resolver } from "../expressions/evaluate";
import { isEmptyValue, isFiniteNumber, isTruthy } from "../expressions/operators";
import type { Expression } from "../expressions/types";
import { buildFieldIndex, type FieldIndex } from "./fieldIndex";
import { hasCalculation, type FormField, type FormSchema, type GroupField, type LeafField } from "./schema";

export interface FormEngineOptions {
  /** Clock used for "today"; injected so validation is reproducible. */
  now?: Date;
}

export type ValidationMode =
  /** Drafts may be incomplete: required checks are skipped, everything else applies. */
  | "draft"
  | "submit";

export interface FieldError {
  /** Answer path, e.g. "vehicleReg" or "damagedItems[1].amount"; "_form" for form-level rules */
  path: string;
  code: "required" | "type" | "min" | "max" | "minLength" | "maxLength" | "pattern" | "option" | "minItems" | "maxItems" | "rule";
  message: string;
}

export interface SubmissionResult {
  valid: boolean;
  errors: FieldError[];
  /** Clean answers: only visible fields, calculated values filled in, unknown keys dropped */
  data: Record<string, unknown>;
}

export class FormCycleError extends Error {
  constructor(node: string) {
    super(`Circular dependency detected while evaluating "${node}"`);
    this.name = "FormCycleError";
  }
}

const TEXT_DEFAULT_MAX = 1_000;
const TEXTAREA_DEFAULT_MAX = 10_000;
const GROUP_HARD_MAX = 100;

const FORMATS: Record<string, { regex: RegExp; message: string }> = {
  email: { regex: /^[^\s@]+@[^\s@]+\.[^\s@]+$/, message: "must be a valid email address" },
  phone: { regex: /^\+?[0-9 ()-]{7,20}$/, message: "must be a valid phone number" },
  alphanumeric: { regex: /^[A-Za-z0-9]+$/, message: "may only contain letters and numbers" },
};

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const ownValue = (source: unknown, key: string): unknown =>
  isPlainObject(source) && Object.hasOwn(source, key) ? source[key] : undefined;

const itemPath = (groupKey: string, index: number, key: string) => `${groupKey}[${index}].${key}`;

/**
 * Evaluates a form definition against a set of answers.
 *
 * Everything is computed lazily and memoized: asking for one field's value
 * pulls in exactly the answers, visibility conditions and calculations it
 * depends on, in the right order, without needing a precomputed sort.
 * The same class runs in the browser (live form behaviour) and on the server
 * (authoritative validation), so both always agree.
 */
export class FormRuntime {
  private readonly index: FieldIndex;
  private readonly memo = new Map<string, unknown>();
  private readonly evaluating = new Set<string>();
  private readonly now: Date;

  constructor(
    readonly schema: FormSchema,
    private readonly answers: unknown,
    options: FormEngineOptions = {},
  ) {
    this.index = buildFieldIndex(schema);
    this.now = options.now ?? new Date();
  }

  get today() {
    return toIsoDate(this.now);
  }

  /** Memoized computation with a runtime guard against circular definitions. */
  private cached<T>(key: string, compute: () => T): T {
    if (this.memo.has(key)) return this.memo.get(key) as T;
    if (this.evaluating.has(key)) throw new FormCycleError(key);

    this.evaluating.add(key);
    try {
      const result = compute();
      this.memo.set(key, result);
      return result;
    } finally {
      this.evaluating.delete(key);
    }
  }

  private evaluate(expression: Expression, resolver: Resolver) {
    return evaluateExpression(expression, resolver, { now: this.now });
  }

  /** Variables visible to top-level expressions: top-level fields and whole groups. */
  readonly rootResolver: Resolver = (name) => {
    const entry = this.index.fields.get(name);
    if (!entry || entry.groupKey !== null) return undefined;
    return this.value(name);
  };

  /** Inside a group row: the row's own fields first, then top-level fields. */
  itemResolver(groupKey: string, index: number): Resolver {
    return (name) => {
      const entry = this.index.fields.get(name);
      if (entry?.groupKey === groupKey) return this.itemValue(groupKey, index, name);
      return this.rootResolver(name);
    };
  }

  isSectionVisible(sectionKey: string): boolean {
    return this.cached(`section:${sectionKey}`, () => {
      const section = this.index.sections.get(sectionKey)?.section;
      if (!section) return false;
      return section.visibleWhen === undefined || isTruthy(this.evaluate(section.visibleWhen, this.rootResolver));
    });
  }

  isVisible(key: string): boolean {
    return this.cached(`visible:${key}`, () => {
      const entry = this.index.fields.get(key);
      if (!entry || entry.groupKey !== null) return false;
      if (!this.isSectionVisible(entry.sectionKey)) return false;
      return entry.field.visibleWhen === undefined || isTruthy(this.evaluate(entry.field.visibleWhen, this.rootResolver));
    });
  }

  isItemVisible(groupKey: string, index: number, key: string): boolean {
    return this.cached(`visible:${itemPath(groupKey, index, key)}`, () => {
      if (!this.isVisible(groupKey)) return false;
      const field = this.index.fields.get(key)?.field;
      if (!field) return false;
      return field.visibleWhen === undefined || isTruthy(this.evaluate(field.visibleWhen, this.itemResolver(groupKey, index)));
    });
  }

  /** The effective value of a top-level field: null when hidden, computed when calculated. */
  value(key: string): unknown {
    return this.cached(`value:${key}`, () => {
      const entry = this.index.fields.get(key);
      if (!entry || entry.groupKey !== null || !this.isVisible(key)) return null;
      const { field } = entry;

      if (field.type === "group") {
        return this.rawItems(key).map((_, i) => this.itemRecord(field, i));
      }
      if (hasCalculation(field)) return this.coerceCalculated(field, this.evaluate(field.calculate, this.rootResolver));
      return ownValue(this.answers, key) ?? null;
    });
  }

  itemValue(groupKey: string, index: number, key: string): unknown {
    return this.cached(`value:${itemPath(groupKey, index, key)}`, () => {
      if (!this.isItemVisible(groupKey, index, key)) return null;
      const field = this.index.fields.get(key)!.field;
      if (hasCalculation(field)) {
        return this.coerceCalculated(field, this.evaluate(field.calculate, this.itemResolver(groupKey, index)));
      }
      return ownValue(this.rawItems(groupKey)[index], key) ?? null;
    });
  }

  isRequired(key: string): boolean {
    const field = this.index.fields.get(key)?.field;
    if (!field || hasCalculation(field)) return false;
    return Boolean(field.required) || (field.requiredWhen !== undefined && isTruthy(this.evaluate(field.requiredWhen, this.rootResolver)));
  }

  isItemRequired(groupKey: string, index: number, key: string): boolean {
    const field = this.index.fields.get(key)?.field;
    if (!field || hasCalculation(field)) return false;
    return (
      Boolean(field.required) ||
      (field.requiredWhen !== undefined && isTruthy(this.evaluate(field.requiredWhen, this.itemResolver(groupKey, index))))
    );
  }

  /** Raw rows submitted for a group (anything that is not a list counts as no rows). */
  rawItems(groupKey: string): unknown[] {
    const raw = ownValue(this.answers, groupKey);
    return Array.isArray(raw) ? raw.slice(0, GROUP_HARD_MAX) : [];
  }

  private itemRecord(group: GroupField, index: number): Record<string, unknown> {
    const record: Record<string, unknown> = {};
    for (const child of group.fields) {
      const value = this.itemValue(group.key, index, child.key);
      if (value !== null) record[child.key] = value;
    }
    return record;
  }

  private coerceCalculated(field: FormField, result: unknown): unknown {
    switch (field.type) {
      case "number":
        return isFiniteNumber(result) ? result : null;
      case "date":
        return isIsoDate(result) ? result : null;
      default:
        return result === null || result === undefined ? null : String(result);
    }
  }
}

/* ------------------------------------------------------------------------ */

const checkLeaf = (
  field: LeafField,
  value: unknown,
  path: string,
  today: string,
): FieldError | null => {
  const fail = (code: FieldError["code"], message: string): FieldError => ({ path, code, message: `${field.label} ${message}` });

  switch (field.type) {
    case "text":
    case "textarea": {
      if (typeof value !== "string") return fail("type", "must be text");
      const max = field.maxLength ?? (field.type === "text" ? TEXT_DEFAULT_MAX : TEXTAREA_DEFAULT_MAX);
      if (field.minLength !== undefined && value.length < field.minLength) {
        return fail("minLength", `must be at least ${field.minLength} characters`);
      }
      if (value.length > max) return fail("maxLength", `must be at most ${max} characters`);
      if (field.type === "text") {
        if (field.format && !FORMATS[field.format].regex.test(value)) return fail("pattern", FORMATS[field.format].message);
        if (field.pattern && !new RegExp(field.pattern).test(value)) {
          return fail("pattern", field.patternMessage ?? "has an invalid format");
        }
      }
      return null;
    }

    case "number": {
      if (!isFiniteNumber(value)) return fail("type", "must be a number");
      if (field.integer && !Number.isInteger(value)) return fail("type", "must be a whole number");
      if (field.min !== undefined && value < field.min) return fail("min", `must be at least ${field.min}`);
      if (field.max !== undefined && value > field.max) return fail("max", `must be at most ${field.max}`);
      return null;
    }

    case "date": {
      if (!isIsoDate(value)) return fail("type", "must be a valid date (YYYY-MM-DD)");
      const min = field.minDate === "today" ? today : field.minDate;
      const max = field.maxDate === "today" ? today : field.maxDate;
      if (min && value < min) return fail("min", `must be on or after ${min}`);
      if (max && value > max) return fail("max", `must be on or before ${max}`);
      return null;
    }

    case "select":
    case "radio": {
      const allowed = new Set(field.options.map((option) => option.value));
      if (field.type === "select" && field.multiple) {
        if (!Array.isArray(value) || !value.every((v) => typeof v === "string")) return fail("type", "must be a list of choices");
        if (new Set(value).size !== value.length) return fail("option", "contains a choice more than once");
        return value.every((v) => allowed.has(v)) ? null : fail("option", "contains an invalid choice");
      }
      return typeof value === "string" && allowed.has(value) ? null : fail("option", "has an invalid choice");
    }

    case "checkbox": {
      if (!field.options) return typeof value === "boolean" ? null : fail("type", "must be checked or unchecked");
      const allowed = new Set(field.options.map((option) => option.value));
      if (!Array.isArray(value) || !value.every((v) => typeof v === "string" && allowed.has(v))) {
        return fail("option", "contains an invalid choice");
      }
      return new Set(value).size === value.length ? null : fail("option", "contains a choice more than once");
    }

    case "file": {
      if (!Array.isArray(value) || !value.every((v) => typeof v === "string" && v.length > 0 && v.length <= 100)) {
        return fail("type", "must be a list of uploaded documents");
      }
      const maxFiles = field.maxFiles ?? 1;
      return value.length > maxFiles ? fail("maxItems", `accepts at most ${maxFiles} file(s)`) : null;
    }
  }
};

/** An unticked single checkbox counts as empty, so "required" means "must be ticked". */
const isBlank = (field: FormField, value: unknown) =>
  isEmptyValue(value) || (field.type === "checkbox" && !field.options && value === false);

/**
 * Validates answers against a form definition. Hidden fields are ignored and
 * removed from the result (a hidden field cannot smuggle data in), calculated
 * fields are recomputed (client-sent values are ignored), and every error is
 * reported with the exact answer path so the UI can show it next to the field.
 */
export const validateSubmission = (
  schema: FormSchema,
  answers: unknown,
  options: FormEngineOptions & { mode?: ValidationMode } = {},
): SubmissionResult => {
  const mode = options.mode ?? "submit";
  const runtime = new FormRuntime(schema, answers, options);
  const errors: FieldError[] = [];
  const data: Record<string, unknown> = {};

  if (!isPlainObject(answers)) {
    return { valid: false, errors: [{ path: "_form", code: "type", message: "Answers must be an object" }], data };
  }

  const checkRules = (field: FormField, path: string, resolver: Resolver) => {
    for (const rule of field.rules ?? []) {
      const applies = rule.when === undefined || isTruthy(evaluateExpression(rule.when, resolver, { now: options.now }));
      if (applies && !isTruthy(evaluateExpression(rule.assert, resolver, { now: options.now }))) {
        errors.push({ path, code: "rule", message: rule.message });
      }
    }
  };

  const checkField = (field: LeafField, value: unknown, path: string, required: boolean, resolver: Resolver) => {
    if (isBlank(field, value)) {
      if (required && mode === "submit") errors.push({ path, code: "required", message: `${field.label} is required` });
      return false;
    }
    const error = checkLeaf(field, value, path, runtime.today);
    if (error) {
      errors.push(error);
      return false;
    }
    checkRules(field, path, resolver);
    return true;
  };

  for (const section of schema.sections) {
    if (!runtime.isSectionVisible(section.key)) continue;

    for (const field of section.fields) {
      if (!runtime.isVisible(field.key)) continue;

      if (field.type !== "group") {
        const value = runtime.value(field.key);
        if (checkField(field, value, field.key, runtime.isRequired(field.key), runtime.rootResolver)) {
          data[field.key] = value;
        }
        continue;
      }

      // Repeatable group
      const raw = ownValue(answers, field.key);
      if (raw !== undefined && raw !== null && !Array.isArray(raw)) {
        errors.push({ path: field.key, code: "type", message: `${field.label} must be a list` });
        continue;
      }
      const rows = Array.isArray(raw) ? raw : [];
      const minItems = Math.max(field.minItems ?? 0, field.required || runtime.isRequired(field.key) ? 1 : 0);
      const maxItems = Math.min(field.maxItems ?? GROUP_HARD_MAX, GROUP_HARD_MAX);

      if (mode === "submit" && rows.length < minItems) {
        errors.push({
          path: field.key,
          code: rows.length === 0 ? "required" : "minItems",
          message: `${field.label} needs at least ${minItems} ${minItems === 1 ? "entry" : "entries"}`,
        });
      }
      if (rows.length > maxItems) {
        errors.push({ path: field.key, code: "maxItems", message: `${field.label} allows at most ${maxItems} entries` });
      }

      const cleanRows: Record<string, unknown>[] = [];
      rows.slice(0, maxItems).forEach((row, i) => {
        if (!isPlainObject(row)) {
          errors.push({ path: `${field.key}[${i}]`, code: "type", message: `${field.label} entry ${i + 1} is invalid` });
          return;
        }
        const cleanRow: Record<string, unknown> = {};
        for (const child of field.fields) {
          if (!runtime.isItemVisible(field.key, i, child.key)) continue;
          const value = runtime.itemValue(field.key, i, child.key);
          const path = itemPath(field.key, i, child.key);
          const required = runtime.isItemRequired(field.key, i, child.key);
          if (checkField(child, value, path, required, runtime.itemResolver(field.key, i))) cleanRow[child.key] = value;
        }
        cleanRows.push(cleanRow);
      });

      checkRules(field, field.key, runtime.rootResolver);
      data[field.key] = cleanRows;
    }
  }

  for (const rule of schema.rules ?? []) {
    const applies = rule.when === undefined || isTruthy(evaluateExpression(rule.when, runtime.rootResolver, { now: options.now }));
    if (applies && !isTruthy(evaluateExpression(rule.assert, runtime.rootResolver, { now: options.now }))) {
      errors.push({ path: rule.field ?? "_form", code: "rule", message: rule.message });
    }
  }

  return { valid: errors.length === 0, errors, data };
};
