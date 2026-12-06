import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import type { Expression, FieldOption, FormField, LeafField } from "@claimhub/shared";
import { JsonExpressionEditor } from "@/components/rules/ConditionEditor";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { calculationToExpression, parseCalculation, type Calculation } from "./expressions";
import { keyFromLabel } from "./model";

// Condition and JSON editors are shared with products, workflows and business rules
export { ConditionEditor, JsonExpressionEditor } from "@/components/rules/ConditionEditor";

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
