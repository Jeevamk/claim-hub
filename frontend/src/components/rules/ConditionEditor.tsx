import { useEffect, useState } from "react";
import { Braces, Plus, X } from "lucide-react";
import {
  CLAIM_PRIORITIES,
  INSURANCE_TYPES,
  validateExpression,
  type Expression,
  type LeafField,
  type VariableCatalog,
  type VariableType,
} from "@claimhub/shared";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { COMPARATORS, conditionToExpression, NO_VALUE, parseCondition, type Comparator, type ConditionRow } from "@/features/forms/builder/expressions";

/** Something a condition can test: a form field or a claim variable. */
export interface ConditionTarget {
  key: string;
  label: string;
  kind: VariableType;
  options?: Array<{ value: string; label: string }>;
}

const humanize = (text: string) => text.replace(/([A-Z])/g, " $1").replace(/^./, (c) => c.toUpperCase());

/** Fixed choices for well-known variables, so admins pick instead of type. */
const KNOWN_OPTIONS: Record<string, string[]> = {
  "product.insuranceType": [...INSURANCE_TYPES],
  "policy.status": ["active", "cancelled"],
  "claim.priority": [...CLAIM_PRIORITIES],
};

/** The claim variables a rule may read, as condition targets ("claim.amount" → "Claim amount"). */
export const catalogTargets = (catalog: VariableCatalog): ConditionTarget[] =>
  Object.entries(catalog).flatMap(([root, fields]) =>
    Object.entries(fields).map(([field, kind]) => {
      const key = `${root}.${field}`;
      return {
        key,
        label: `${humanize(root)} ${humanize(field).toLowerCase()}`,
        kind,
        options: KNOWN_OPTIONS[key]?.map((value) => ({ value, label: humanize(value) })),
      };
    }),
  );

/** Form fields as targets; `prefix` is "answers." when the condition runs on the claim context. */
export const fieldTargets = (fields: LeafField[], prefix = ""): ConditionTarget[] =>
  fields.map((field) => ({
    key: `${prefix}${field.key}`,
    label: prefix ? `Answer: ${field.label}` : field.label,
    kind: field.type === "number" ? "number" : field.type === "date" ? "date" : field.type === "checkbox" && !field.options ? "boolean" : "text",
    options: "options" in field ? field.options : undefined,
  }));

/* ------------------------------- JSON editor ------------------------------- */

/** Raw expression editing for anything the row editor cannot express. Checked as you type. */
export const JsonExpressionEditor = ({ value, onChange, id }: { value: Expression | undefined; onChange: (value: Expression | undefined) => void; id: string }) => {
  const [text, setText] = useState(() => (value === undefined ? "" : JSON.stringify(value, null, 2)));
  const [error, setError] = useState<string | null>(null);

  const apply = (next: string) => {
    setText(next);
    if (!next.trim()) {
      setError(null);
      return onChange(undefined);
    }
    try {
      const parsed = JSON.parse(next) as Expression;
      const issues = validateExpression(parsed);
      if (issues.length) return setError(`${issues[0].path}: ${issues[0].message}`);
      setError(null);
      onChange(parsed);
    } catch {
      setError("Not valid JSON yet");
    }
  };

  return (
    <div className="grid gap-1">
      <Textarea id={id} value={text} onChange={(e) => apply(e.target.value)} rows={5} className="font-mono text-xs" spellCheck={false} aria-invalid={Boolean(error)} />
      <p className={error ? "text-xs text-danger" : "text-xs text-muted-foreground"}>{error ?? 'e.g. { "op": ">", "args": [{ "var": "claim.amount" }, 1000] }'}</p>
    </div>
  );
};

/* ---------------------------- condition editor ---------------------------- */

const ValueInput = ({ target, row, onValue }: { target: ConditionTarget | undefined; row: ConditionRow; onValue: (value: ConditionRow["value"]) => void }) => {
  if (target?.options) {
    return (
      <Select value={String(row.value ?? "")} onChange={(e) => onValue(e.target.value)} aria-label="Value">
        <option value="">Choose…</option>
        {target.options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </Select>
    );
  }
  switch (target?.kind) {
    case "boolean":
      return (
        <Select value={String(row.value ?? true)} onChange={(e) => onValue(e.target.value === "true")} aria-label="Value">
          <option value="true">Yes</option>
          <option value="false">No</option>
        </Select>
      );
    case "number":
      return <Input type="number" value={typeof row.value === "number" ? row.value : ""} onChange={(e) => onValue(e.target.value === "" ? null : Number(e.target.value))} aria-label="Value" />;
    case "date":
      return <Input type="date" value={String(row.value ?? "")} onChange={(e) => onValue(e.target.value)} aria-label="Value" />;
    default:
      return <Input value={String(row.value ?? "")} onChange={(e) => onValue(e.target.value)} aria-label="Value" />;
  }
};

const defaultValue = (target: ConditionTarget): ConditionRow["value"] =>
  target.options ? target.options[0].value : target.kind === "boolean" ? true : target.kind === "number" ? 0 : null;

/**
 * Conditions as rows of "what / comparison / value", joined by all or any.
 * Shapes the rows cannot show open in the JSON editor, so nothing is lost.
 */
export const ConditionEditor = ({
  id,
  value,
  onChange,
  targets,
  emptyText,
}: {
  id: string;
  value: Expression | undefined;
  onChange: (value: Expression | undefined) => void;
  targets: ConditionTarget[];
  emptyText: string;
}) => {
  const parsed = parseCondition(value);
  const [advanced, setAdvanced] = useState(parsed === null);
  useEffect(() => {
    if (parsed === null) setAdvanced(true);
  }, [parsed]);

  if (advanced || parsed === null) {
    return (
      <div className="grid gap-2">
        <JsonExpressionEditor id={id} value={value} onChange={onChange} />
        {parsed !== null && (
          <Button variant="link" size="sm" className="justify-self-start" onClick={() => setAdvanced(false)}>
            Use the simple editor
          </Button>
        )}
      </div>
    );
  }

  const update = (rows: ConditionRow[], join = parsed.join) => onChange(conditionToExpression({ join, rows }));
  const setRow = (index: number, patch: Partial<ConditionRow>) => update(parsed.rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));

  return (
    <div className="grid gap-2">
      {parsed.rows.length === 0 && <p className="text-xs text-muted-foreground">{emptyText}</p>}
      {parsed.rows.length > 1 && (
        <Select value={parsed.join} onChange={(e) => update(parsed.rows, e.target.value as "and" | "or")} aria-label="Combine conditions" className="w-52">
          <option value="and">All of these are true</option>
          <option value="or">Any of these is true</option>
        </Select>
      )}
      {parsed.rows.map((row, index) => {
        const target = targets.find((t) => t.key === row.field);
        return (
          <div key={index} className="grid gap-1.5 rounded-md border border-border p-2">
            <div className="flex gap-1.5">
              <Select
                value={row.field}
                onChange={(e) => {
                  const next = targets.find((t) => t.key === e.target.value);
                  setRow(index, { field: e.target.value, value: next ? defaultValue(next) : null });
                }}
                aria-label="Field"
                className="flex-1"
              >
                {!target && <option value={row.field}>{row.field}</option>}
                {targets.map((t) => (
                  <option key={t.key} value={t.key}>
                    {t.label}
                  </option>
                ))}
              </Select>
              <Button variant="ghost" size="icon-sm" onClick={() => update(parsed.rows.filter((_, i) => i !== index))} aria-label="Remove condition">
                <X />
              </Button>
            </div>
            <Select value={row.comparator} onChange={(e) => setRow(index, { comparator: e.target.value as Comparator })} aria-label="Comparison">
              {COMPARATORS.filter((c) => c.value !== "contains" || target?.kind === "list" || target?.kind === "text" || !target).map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </Select>
            {!NO_VALUE.includes(row.comparator) && (
              <div className="grid gap-1.5 sm:grid-cols-[9rem_1fr]">
                <Select
                  value={row.valueField !== undefined ? "field" : "value"}
                  onChange={(e) =>
                    setRow(
                      index,
                      e.target.value === "field"
                        ? { valueField: targets.find((t) => t.key !== row.field)?.key ?? row.field, value: null }
                        : { valueField: undefined, value: target ? defaultValue(target) : null },
                    )
                  }
                  aria-label="Compare with"
                >
                  <option value="value">a value</option>
                  <option value="field">another field</option>
                </Select>
                {row.valueField !== undefined ? (
                  <Select value={row.valueField} onChange={(e) => setRow(index, { valueField: e.target.value })} aria-label="Other field">
                    {targets
                      .filter((t) => t.key !== row.field)
                      .map((t) => (
                        <option key={t.key} value={t.key}>
                          {t.label}
                        </option>
                      ))}
                  </Select>
                ) : (
                  <ValueInput target={target} row={row} onValue={(v) => setRow(index, { value: v })} />
                )}
              </div>
            )}
          </div>
        );
      })}
      <div className="flex flex-wrap gap-2">
        <Button
          variant="outline"
          size="sm"
          disabled={!targets.length}
          onClick={() => {
            const first = targets[0];
            update([...parsed.rows, { field: first.key, comparator: first.kind === "list" ? "contains" : "==", value: defaultValue(first) }]);
          }}
        >
          <Plus /> Add condition
        </Button>
        <Button variant="ghost" size="sm" onClick={() => setAdvanced(true)}>
          <Braces /> JSON
        </Button>
      </div>
    </div>
  );
};
