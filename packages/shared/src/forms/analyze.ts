import { collectReferences, validateExpression } from "../expressions/validate";
import type { Expression } from "../expressions/types";
import { buildFieldIndex, type FieldIndex } from "./fieldIndex";
import { formSchemaDefinition, hasCalculation, type FormField, type FormSchema } from "./schema";

export interface SchemaIssue {
  /** Where in the schema the problem is, e.g. "sections.0.fields.2.calculate" */
  path: string;
  code:
    | "INVALID_STRUCTURE"
    | "DUPLICATE_KEY"
    | "INVALID_EXPRESSION"
    | "UNKNOWN_FIELD"
    | "INVALID_SCOPE"
    | "CIRCULAR_DEPENDENCY"
    | "INVALID_RANGE"
    | "DUPLICATE_OPTION"
    | "UNSAFE_PATTERN"
    | "TOO_MANY_FIELDS";
  message: string;
  /** For circular dependencies: the keys of the fields in the loop (lets the builder highlight them) */
  fields?: string[];
}

export type SchemaAnalysis =
  | { valid: true; schema: FormSchema; issues: [] }
  | { valid: false; schema?: FormSchema; issues: SchemaIssue[] };

const MAX_FIELDS = 300;

// Nested quantifiers such as (a+)+ can make a regex take exponential time
// (ReDoS). Admin-written patterns run on the server for every submission.
const NESTED_QUANTIFIER = /\((?:[^()\\]|\\.)*[+*}](?:[^()\\]|\\.)*\)\s*[+*{]/;

/** One expression attached to the form, with the scope its variables resolve in. */
interface ExpressionSite {
  expression: Expression;
  path: string;
  /** null = top level; otherwise the group whose item fields are in scope */
  scope: string | null;
}

const collectExpressionSites = (schema: FormSchema, index: FieldIndex): ExpressionSite[] => {
  const sites: ExpressionSite[] = [];

  for (const { section, location } of index.sections.values()) {
    if (section.visibleWhen) sites.push({ expression: section.visibleWhen, path: `${location}.visibleWhen`, scope: null });
  }

  for (const { field, groupKey, location } of index.fields.values()) {
    // A group's own conditions are evaluated outside any one item
    const scope = groupKey;
    const add = (expression: Expression | undefined, suffix: string) => {
      if (expression !== undefined) sites.push({ expression, path: `${location}.${suffix}`, scope });
    };

    add(field.visibleWhen, "visibleWhen");
    add(field.requiredWhen, "requiredWhen");
    if (hasCalculation(field)) add(field.calculate, "calculate");
    field.rules?.forEach((rule, i) => {
      add(rule.when, `rules.${i}.when`);
      add(rule.assert, `rules.${i}.assert`);
    });
  }

  schema.rules?.forEach((rule, i) => {
    if (rule.when !== undefined) sites.push({ expression: rule.when, path: `rules.${i}.when`, scope: null });
    sites.push({ expression: rule.assert, path: `rules.${i}.assert`, scope: null });
  });

  return sites;
};

const checkReferences = (site: ExpressionSite, index: FieldIndex): SchemaIssue[] => {
  const issues: SchemaIssue[] = [];
  const { vars, itemFields } = collectReferences(site.expression);

  for (const name of vars) {
    const target = index.fields.get(name);
    if (!target) {
      issues.push({ path: site.path, code: "UNKNOWN_FIELD", message: `References unknown field "${name}"` });
    } else if (target.groupKey !== null && target.groupKey !== site.scope) {
      issues.push({
        path: site.path,
        code: "INVALID_SCOPE",
        message: `"${name}" belongs to repeatable group "${target.groupKey}"; use sum(${target.groupKey}, "${name}") or count(${target.groupKey}) instead`,
      });
    }
  }

  for (const { list, field } of itemFields) {
    const group = index.fields.get(list);
    if (!group) continue; // already reported as unknown
    if (group.field.type !== "group") {
      issues.push({ path: site.path, code: "INVALID_SCOPE", message: `"${list}" is not a repeatable group` });
    } else if (!group.field.fields.some((child) => child.key === field)) {
      issues.push({ path: site.path, code: "UNKNOWN_FIELD", message: `Group "${list}" has no field "${field}"` });
    }
  }

  return issues;
};

const checkFieldSettings = (field: FormField, location: string): SchemaIssue[] => {
  const issues: SchemaIssue[] = [];
  const range = (low: unknown, high: unknown, what: string) => {
    if (low !== undefined && high !== undefined && (low as number | string) > (high as number | string)) {
      issues.push({ path: location, code: "INVALID_RANGE", message: `${what}: minimum is greater than maximum` });
    }
  };

  switch (field.type) {
    case "text":
    case "textarea":
      range(field.minLength, field.maxLength, "Length");
      if (field.type === "text" && field.pattern !== undefined) {
        try {
          new RegExp(field.pattern);
          if (NESTED_QUANTIFIER.test(field.pattern)) {
            issues.push({
              path: `${location}.pattern`,
              code: "UNSAFE_PATTERN",
              message: "Pattern has nested repetition (e.g. (a+)+), which can freeze validation",
            });
          }
        } catch {
          issues.push({ path: `${location}.pattern`, code: "UNSAFE_PATTERN", message: "Pattern is not a valid regular expression" });
        }
      }
      break;
    case "number":
      range(field.min, field.max, "Value");
      break;
    case "date":
      if (field.minDate !== "today" && field.maxDate !== "today") range(field.minDate, field.maxDate, "Date");
      break;
    case "group":
      range(field.minItems, field.maxItems, "Items");
      break;
  }

  if ("options" in field && field.options) {
    const seen = new Set<string>();
    for (const option of field.options) {
      if (seen.has(option.value)) {
        issues.push({ path: `${location}.options`, code: "DUPLICATE_OPTION", message: `Option value "${option.value}" is used twice` });
      }
      seen.add(option.value);
    }
  }

  return issues;
};

/* ------------------------------------------------------------------------ *
 * Dependency graph
 *
 * Two kinds of node per field: its VALUE and its VISIBILITY (a hidden field
 * has no value). Edges point from a node to what it is computed from:
 *   value(f)       -> visible(f)                 hidden fields have no value
 *   value(f)       -> value(x)  for x in f.calculate
 *   value(group)   -> value(child)               a group's value is its rows
 *   visible(f)     -> visible(parent section or group)
 *   visible(f)     -> value(x)  for x in f.visibleWhen
 * Splitting value from visibility avoids false alarms: a group depends on its
 * children's values while each child depends only on the group's visibility.
 * Validation rules and requiredWhen produce no values, so they cannot cause loops.
 * ------------------------------------------------------------------------ */

const valueNode = (key: string) => `value:${key}`;
const visibleNode = (key: string) => `visible:${key}`;
const sectionNode = (key: string) => `section:${key}`;

const buildDependencyGraph = (index: FieldIndex): Map<string, Set<string>> => {
  const graph = new Map<string, Set<string>>();
  const edge = (from: string, to: string) => {
    if (!graph.has(from)) graph.set(from, new Set());
    graph.get(from)!.add(to);
  };
  const depsOf = (expression: Expression) => {
    const { vars, itemFields } = collectReferences(expression);
    return [...vars, ...itemFields.map((ref) => ref.field)];
  };

  for (const { section } of index.sections.values()) {
    if (section.visibleWhen) depsOf(section.visibleWhen).forEach((v) => edge(sectionNode(section.key), valueNode(v)));
  }

  for (const { field, sectionKey, groupKey } of index.fields.values()) {
    edge(valueNode(field.key), visibleNode(field.key));
    edge(visibleNode(field.key), groupKey ? visibleNode(groupKey) : sectionNode(sectionKey));

    if (hasCalculation(field)) depsOf(field.calculate).forEach((v) => edge(valueNode(field.key), valueNode(v)));
    if (field.visibleWhen) depsOf(field.visibleWhen).forEach((v) => edge(visibleNode(field.key), valueNode(v)));
    if (field.type === "group") field.fields.forEach((child) => edge(valueNode(field.key), valueNode(child.key)));
  }

  return graph;
};

const describeNode = (node: string) => {
  const [kind, key] = node.split(":");
  return kind === "section" ? `section "${key}"` : key;
};

/** Depth-first search; every back edge closes a cycle. Each cycle is reported once. */
const findCycles = (graph: Map<string, Set<string>>): string[][] => {
  const state = new Map<string, "visiting" | "done">();
  const stack: string[] = [];
  const cycles: string[][] = [];
  const seen = new Set<string>();

  const visit = (node: string) => {
    state.set(node, "visiting");
    stack.push(node);

    for (const next of graph.get(node) ?? []) {
      if (state.get(next) === "visiting") {
        const cycle = [...stack.slice(stack.indexOf(next)), next];
        const signature = [...new Set(cycle)].sort().join("|");
        if (!seen.has(signature)) {
          seen.add(signature);
          cycles.push(cycle);
        }
      } else if (!state.has(next)) {
        visit(next);
      }
    }

    stack.pop();
    state.set(node, "done");
  };

  for (const node of graph.keys()) if (!state.has(node)) visit(node);
  return cycles;
};

/** "value:total -> value:tax -> visible:tax -> value:total" becomes "total → tax → total". */
const formatCycle = (cycle: string[]) => {
  const labels = cycle.map(describeNode).filter((label, i, all) => i === 0 || label !== all[i - 1]);
  // Always end where the loop started, including self-references ("n → n")
  if (labels.length === 1 || labels[labels.length - 1] !== labels[0]) labels.push(labels[0]);
  return labels.join(" → ");
};

/**
 * Checks a form definition before it is saved or published. Beyond the JSON
 * structure it verifies keys, expressions, field references, scope rules,
 * value ranges and that no field depends on itself (directly or indirectly).
 */
export const analyzeFormSchema = (input: unknown): SchemaAnalysis => {
  const parsed = formSchemaDefinition.safeParse(input);
  if (!parsed.success) {
    return {
      valid: false,
      issues: parsed.error.issues.map((issue) => ({
        path: issue.path.map(String).join("."),
        code: "INVALID_STRUCTURE",
        message: issue.message,
      })),
    };
  }

  const schema = parsed.data;
  const index = buildFieldIndex(schema);
  const issues: SchemaIssue[] = [];

  if (index.fields.size > MAX_FIELDS) {
    issues.push({ path: "sections", code: "TOO_MANY_FIELDS", message: `A form can have at most ${MAX_FIELDS} fields` });
  }

  for (const duplicate of index.duplicates) {
    issues.push({
      path: `${duplicate.location}.key`,
      code: "DUPLICATE_KEY",
      message: `${duplicate.kind === "field" ? "Field" : "Section"} key "${duplicate.key}" is used more than once`,
    });
  }

  for (const { field, location } of index.fields.values()) issues.push(...checkFieldSettings(field, location));

  let expressionsValid = true;
  for (const site of collectExpressionSites(schema, index)) {
    const expressionIssues = validateExpression(site.expression);
    if (expressionIssues.length) {
      expressionsValid = false;
      for (const issue of expressionIssues) {
        issues.push({
          path: issue.path === "(root)" ? site.path : `${site.path}.${issue.path}`,
          code: "INVALID_EXPRESSION",
          message: issue.message,
        });
      }
      continue;
    }
    issues.push(...checkReferences(site, index));
  }

  // Only meaningful once every expression is well-formed
  if (expressionsValid) {
    for (const cycle of findCycles(buildDependencyGraph(index))) {
      const fields = [...new Set(cycle.filter((node) => !node.startsWith("section:")).map((node) => node.split(":")[1]))];
      issues.push({ path: "sections", code: "CIRCULAR_DEPENDENCY", message: `Circular dependency: ${formatCycle(cycle)}`, fields });
    }
  }

  return issues.length ? { valid: false, schema, issues } : { valid: true, schema, issues: [] };
};
