import { useEffect, useState } from "react";
import { Braces, Plus, Trash2, X } from "lucide-react";
import { validateExpression, type Expression, type FieldOption, type FormField, type LeafField } from "@claimhub/shared";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import {
  calculationToExpression,
  COMPARATORS,
  conditionToExpression,
  NO_VALUE,
  parseCalculation,
  parseCondition,
  type Calculation,
  type Comparator,
  type ConditionRow,
} from "./expressions";
import { keyFromLabel } from "./model";

/* ------------------------------- JSON editor ------------------------------- */

/** Raw expression editing for rules the simple editors cannot express. Checked as you type. */
export const JsonExpressionEditor = ({
  value,
  onChange,
  id,
}: {
  value: Expression | undefined;
  onChange: (value: Expression | undefined) => void;
  id: string;
}) => {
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
      <p className={error ? "text-xs text-danger" : "text-xs text-muted-foreground"}>{error ?? 'e.g. { "op": ">", "args": [{ "var": "amount" }, 1000] }'}</p>
    </div>
  );
};

/* ---------------------------- condition editor ---------------------------- */

const valueInput = (field: LeafField | undefined, row: ConditionRow, onValue: (value: ConditionRow["value"]) => void, label: string) => {
  if (!field) return <Input value={String(row.value ?? "")} onChange={(e) => onValue(e.target.value)} aria-label={label} />;
  if ("options" in field && field.options) {
    return (
      <Select value={String(row.value ?? "")} onChange={(e) => onValue(e.target.value)} aria-label={label}>
        <option value="">Choose…</option>
        {field.options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </Select>
    );
  }
  if (field.type === "checkbox") {
    return (
      <Select value={String(row.value ?? true)} onChange={(e) => onValue(e.target.value === "true")} aria-label={label}>
        <option value="true">Ticked</option>
        <option value="false">Not ticked</option>
      </Select>
    );
  }
  if (field.type === "number") {
    return <Input type="number" value={typeof row.value === "number" ? row.value : ""} onChange={(e) => onValue(e.target.value === "" ? null : Number(e.target.value))} aria-label={label} />;
  }
  if (field.type === "date") return <Input type="date" value={String(row.value ?? "")} onChange={(e) => onValue(e.target.value)} aria-label={label} />;
  return <Input value={String(row.value ?? "")} onChange={(e) => onValue(e.target.value)} aria-label={label} />;
};

/**
 * "Show this field when ..." as rows of field / comparison / value, joined by
 * all or any. Complex expressions open in the JSON editor instead.
 */
export const ConditionEditor = ({
  id,
  value,
  onChange,
  fields,
  emptyText,
}: {
  id: string;
  value: Expression | undefined;
  onChange: (value: Expression | undefined) => void;
  /** Fields the condition may read */
  fields: LeafField[];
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
        <Select value={parsed.join} onChange={(e) => update(parsed.rows, e.target.value as "and" | "or")} aria-label="Combine conditions" className="w-48">
          <option value="and">All of these are true</option>
          <option value="or">Any of these is true</option>
        </Select>
      )}
      {parsed.rows.map((row, index) => {
        const field = fields.find((f) => f.key === row.field);
        return (
          <div key={index} className="grid gap-1.5 rounded-md border border-border p-2">
            <div className="flex gap-1.5">
              <Select value={row.field} onChange={(e) => setRow(index, { field: e.target.value, value: null })} aria-label="Field" className="flex-1">
                {fields.map((f) => (
                  <option key={f.key} value={f.key}>
                    {f.label}
                  </option>
                ))}
              </Select>
              <Button variant="ghost" size="icon-sm" onClick={() => update(parsed.rows.filter((_, i) => i !== index))} aria-label="Remove condition">
                <X />
              </Button>
            </div>
            <Select value={row.comparator} onChange={(e) => setRow(index, { comparator: e.target.value as Comparator })} aria-label="Comparison">
              {COMPARATORS.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </Select>
            {!NO_VALUE.includes(row.comparator) && valueInput(field, row, (value) => setRow(index, { value }), "Value")}
          </div>
        );
      })}
      <div className="flex flex-wrap gap-2">
        <Button
          variant="outline"
          size="sm"
          disabled={!fields.length}
          onClick={() => {
            const first = fields[0];
            update([...parsed.rows, { field: first.key, comparator: "==", value: "options" in first && first.options ? first.options[0].value : first.type === "checkbox" ? true : null }]);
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

/* --------------------------- calculation editor --------------------------- */

const KIND_LABELS: Record<Calculation["kind"], string> = {
  add: "Add fields together",
  subtract: "Subtract one field from another",
  multiply: "Multiply two fields",
  groupSum: "Total of a column in a repeatable group",
  daysBetween: "Days between two dates",
};

const emptyCalc = (kind: Calculation["kind"]): Calculation =>
  kind === "add"
    ? { kind, fields: [] }
    : kind === "groupSum"
      ? { kind, group: "", column: "" }
      : kind === "daysBetween"
        ? { kind, from: "", to: "" }
        : { kind, a: "", b: "" };

/** A calculated field's formula, picked from common shapes or written as JSON. */
export const CalculationEditor = ({
  id,
  value,
  onChange,
  fields,
  groups,
}: {
  id: string;
  value: Expression | undefined;
  onChange: (value: Expression | undefined) => void;
  /** Top-level fields other than this one */
  fields: LeafField[];
  groups: Array<Extract<FormField, { type: "group" }>>;
}) => {
  const parsed = parseCalculation(value);
  const [draft, setDraft] = useState<Calculation | null>(parsed);
  const [mode, setMode] = useState<"none" | "simple" | "json">(value === undefined ? "none" : parsed ? "simple" : "json");
  const numbers = fields.filter((f) => f.type === "number");
  const dates = fields.filter((f) => f.type === "date");

  const set = (next: Calculation) => {
    setDraft(next);
    onChange(calculationToExpression(next));
  };

  const pick = (label: string, current: string, options: LeafField[], onPick: (key: string) => void) => (
    <Select value={current} onChange={(e) => onPick(e.target.value)} aria-label={label}>
      <option value="">{label}…</option>
      {options.map((f) => (
        <option key={f.key} value={f.key}>
          {f.label}
        </option>
      ))}
    </Select>
  );

  return (
    <div className="grid gap-2">
      <Select
        id={id}
        value={mode === "simple" && draft ? draft.kind : mode}
        onChange={(e) => {
          const next = e.target.value;
          if (next === "none") {
            setMode("none");
            setDraft(null);
            onChange(undefined);
          } else if (next === "json") {
            setMode("json");
          } else {
            setMode("simple");
            set(emptyCalc(next as Calculation["kind"]));
          }
        }}
      >
        <option value="none">Not calculated (customer types it)</option>
        {(Object.keys(KIND_LABELS) as Calculation["kind"][]).map((kind) => (
          <option key={kind} value={kind}>
            {KIND_LABELS[kind]}
          </option>
        ))}
        <option value="json">Custom formula (JSON)</option>
      </Select>

      {mode === "json" && <JsonExpressionEditor id={`${id}-json`} value={value} onChange={onChange} />}

      {mode === "simple" && draft?.kind === "add" && (
        <fieldset className="grid gap-1.5 rounded-md border border-border p-2">
          <legend className="px-1 text-xs text-muted-foreground">Fields to add</legend>
          {numbers.length === 0 && <p className="text-xs text-muted-foreground">Add number fields to the form first.</p>}
          {numbers.map((f) => (
            <label key={f.key} className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="accent-primary"
                checked={draft.fields.includes(f.key)}
                onChange={(e) => set({ kind: "add", fields: e.target.checked ? [...draft.fields, f.key] : draft.fields.filter((k) => k !== f.key) })}
              />
              {f.label}
            </label>
          ))}
        </fieldset>
      )}
      {mode === "simple" && (draft?.kind === "subtract" || draft?.kind === "multiply") && (
        <div className="grid gap-1.5">
          {pick("First field", draft.a, numbers, (a) => set({ ...draft, a }))}
          <span className="text-center text-xs text-muted-foreground">{draft.kind === "subtract" ? "minus" : "times"}</span>
          {pick("Second field", draft.b, numbers, (b) => set({ ...draft, b }))}
        </div>
      )}
      {mode === "simple" && draft?.kind === "groupSum" && (
        <div className="grid gap-1.5">
          <Select value={draft.group} onChange={(e) => set({ kind: "groupSum", group: e.target.value, column: "" })} aria-label="Group">
            <option value="">Group…</option>
            {groups.map((g) => (
              <option key={g.key} value={g.key}>
                {g.label}
              </option>
            ))}
          </Select>
          {pick(
            "Column",
            draft.column,
            groups.find((g) => g.key === draft.group)?.fields.filter((c) => c.type === "number") ?? [],
            (column) => set({ ...draft, column }),
          )}
        </div>
      )}
      {mode === "simple" && draft?.kind === "daysBetween" && (
        <div className="grid gap-1.5">
          {pick("From date", draft.from, dates, (from) => set({ ...draft, from }))}
          {pick("To date", draft.to, dates, (to) => set({ ...draft, to }))}
        </div>
      )}
    </div>
  );
};

/* ----------------------------- options editor ----------------------------- */

/** Choices for dropdowns, radios and checkbox lists. Values are generated from labels. */
export const OptionsEditor = ({ options, onChange }: { options: FieldOption[]; onChange: (options: FieldOption[]) => void }) => {
  // The stored value follows the label only while it is still the generated one;
  // a value conditions may already refer to is never changed behind the admin's back
  const setLabel = (index: number, label: string) => {
    const taken = new Set(options.filter((_, i) => i !== index).map((o) => o.value));
    onChange(
      options.map((o, i) => {
        if (i !== index) return o;
        const generated = o.value === keyFromLabel(o.label || "option", taken);
        return { label, value: generated ? keyFromLabel(label || "option", taken) : o.value };
      }),
    );
  };
  return (
    <div className="grid gap-1.5">
      {options.map((option, index) => (
        <div key={index} className="flex items-center gap-1.5">
          <Input value={option.label} onChange={(e) => setLabel(index, e.target.value)} aria-label={`Option ${index + 1}`} />
          <code className="hidden w-24 truncate text-xs text-muted-foreground sm:block" title="Stored value">
            {option.value}
          </code>
          <Button variant="ghost" size="icon-sm" onClick={() => onChange(options.filter((_, i) => i !== index))} disabled={options.length <= 1} aria-label={`Remove option ${index + 1}`}>
            <Trash2 />
          </Button>
        </div>
      ))}
      <Button
        variant="outline"
        size="sm"
        className="justify-self-start"
        onClick={() => onChange([...options, { label: `Option ${options.length + 1}`, value: keyFromLabel(`Option ${options.length + 1}`, new Set(options.map((o) => o.value))) }])}
      >
        <Plus /> Add option
      </Button>
    </div>
  );
};
