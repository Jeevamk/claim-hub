import { useEffect, useState } from "react";
import { Copy, Trash2 } from "lucide-react";
import { fieldKeySchema, type Expression, type FormField, type FormSchema, type FormSection, type LeafField } from "@claimhub/shared";
import { Button } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { fieldTargets } from "@/components/rules/ConditionEditor";
import { CalculationEditor, ConditionEditor, OptionsEditor, RulesEditor } from "./editors";
import { allKeys, FIELD_TYPE_LABELS, parentGroup } from "./model";

interface Props {
  schema: FormSchema;
  field: FormField;
  issues: string[];
  onProp: (prop: string, value: unknown) => void;
  onRename: (key: string) => void;
  onRemove: () => void;
  onDuplicate?: () => void;
}

/** Fields a rule may read: top-level fields, plus siblings for a field inside a group. */
const readableFields = (schema: FormSchema, self: FormField): LeafField[] => {
  const group = parentGroup(schema, self.key);
  const topLevel = schema.sections.flatMap((s) => s.fields).filter((f): f is LeafField => f.type !== "group" && f.key !== self.key);
  const siblings = group ? group.fields.filter((f) => f.key !== self.key) : [];
  return [...siblings, ...topLevel];
};

/** The key is what answers and rules refer to; it is validated before it is applied. */
const KeyInput = ({ schema, field, onRename }: { schema: FormSchema; field: FormField; onRename: (key: string) => void }) => {
  const [text, setText] = useState(field.key);
  useEffect(() => setText(field.key), [field.key]);
  const taken = allKeys(schema);
  taken.delete(field.key);
  const format = fieldKeySchema.safeParse(text);
  const error = !format.success ? format.error.issues[0].message : taken.has(text) ? "Another field already uses this key" : undefined;

  return (
    <Field id="field-key" label="Key" error={error} hint="Used in rules and stored answers. Renaming updates rules in this form.">
      <Input
        id="field-key"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => !error && text !== field.key && onRename(text)}
        className="font-mono text-xs"
        aria-invalid={Boolean(error)}
      />
    </Field>
  );
};

const NumberProp = ({ id, label, value, onChange }: { id: string; label: string; value: number | undefined; onChange: (v: number | undefined) => void }) => (
  <Field id={id} label={label}>
    <Input id={id} type="number" value={value ?? ""} onChange={(e) => onChange(e.target.value === "" ? undefined : Number(e.target.value))} />
  </Field>
);

/** Settings for the selected field: basics, type-specific limits, and logic (conditions, calculation). */
export const FieldSettings = ({ schema, field, issues, onProp, onRename, onRemove, onDuplicate }: Props) => {
  const readable = readableFields(schema, field);
  const groups = schema.sections.flatMap((s) => s.fields).filter((f): f is Extract<FormField, { type: "group" }> => f.type === "group");
  const f = field as FormField & Record<string, unknown>;
  const canCalculate = field.type === "number" || field.type === "date" || field.type === "text";

  return (
    <div className="grid gap-4">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">{FIELD_TYPE_LABELS[field.type]}</p>
        <div className="flex gap-1">
          {onDuplicate && (
            <Button variant="ghost" size="icon-sm" onClick={onDuplicate} aria-label="Duplicate field" title="Duplicate">
              <Copy />
            </Button>
          )}
          <Button variant="ghost" size="icon-sm" className="text-danger hover:bg-danger-soft" onClick={onRemove} aria-label="Delete field" title="Delete">
            <Trash2 />
          </Button>
        </div>
      </div>

      {issues.length > 0 && (
        <ul className="grid gap-1 rounded-md border border-danger/40 bg-danger-soft px-3 py-2 text-xs text-danger" role="alert">
          {issues.map((issue) => (
            <li key={issue}>{issue}</li>
          ))}
        </ul>
      )}

      <Tabs defaultValue="basics">
        <TabsList>
          <TabsTrigger value="basics">Basics</TabsTrigger>
          <TabsTrigger value="logic">Logic</TabsTrigger>
          {field.type !== "group" && <TabsTrigger value="validation">Validation</TabsTrigger>}
        </TabsList>

        <TabsContent value="basics" className="grid gap-3 pt-3">
          <Field id="field-label" label="Label">
            <Input id="field-label" value={field.label} onChange={(e) => onProp("label", e.target.value)} />
          </Field>
          <KeyInput schema={schema} field={field} onRename={onRename} />
          <Field id="field-help" label="Help text">
            <Textarea id="field-help" value={field.helpText ?? ""} onChange={(e) => onProp("helpText", e.target.value)} rows={2} />
          </Field>
          {field.type !== "group" && (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" className="size-4 accent-primary" checked={field.required === true} onChange={(e) => onProp("required", e.target.checked || undefined)} />
              Always required
            </label>
          )}

          {(field.type === "text" || field.type === "textarea") && (
            <>
              <Field id="field-placeholder" label="Placeholder">
                <Input id="field-placeholder" value={String(f.placeholder ?? "")} onChange={(e) => onProp("placeholder", e.target.value)} />
              </Field>
              <div className="grid grid-cols-2 gap-2">
                <NumberProp id="field-minlength" label="Min length" value={f.minLength as number | undefined} onChange={(v) => onProp("minLength", v)} />
                <NumberProp id="field-maxlength" label="Max length" value={f.maxLength as number | undefined} onChange={(v) => onProp("maxLength", v)} />
              </div>
            </>
          )}
          {field.type === "text" && (
            <Field id="field-format" label="Format">
              <Select id="field-format" value={String(f.format ?? "")} onChange={(e) => onProp("format", e.target.value || undefined)}>
                <option value="">Any text</option>
                <option value="email">Email address</option>
                <option value="phone">Phone number</option>
                <option value="alphanumeric">Letters and numbers only</option>
              </Select>
            </Field>
          )}
          {field.type === "number" && (
            <>
              <div className="grid grid-cols-2 gap-2">
                <NumberProp id="field-min" label="Minimum" value={f.min as number | undefined} onChange={(v) => onProp("min", v)} />
                <NumberProp id="field-max" label="Maximum" value={f.max as number | undefined} onChange={(v) => onProp("max", v)} />
              </div>
              <Field id="field-unit" label="Unit">
                <Input id="field-unit" value={String(f.unit ?? "")} onChange={(e) => onProp("unit", e.target.value)} placeholder="USD, km, days…" />
              </Field>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" className="size-4 accent-primary" checked={f.integer === true} onChange={(e) => onProp("integer", e.target.checked || undefined)} />
                Whole numbers only
              </label>
            </>
          )}
          {field.type === "date" && (
            <div className="grid grid-cols-2 gap-2">
              {(["minDate", "maxDate"] as const).map((prop) => (
                <Field key={prop} id={`field-${prop}`} label={prop === "minDate" ? "Earliest" : "Latest"}>
                  <Select
                    id={`field-${prop}`}
                    value={f[prop] === "today" ? "today" : f[prop] ? "fixed" : ""}
                    onChange={(e) => onProp(prop, e.target.value === "today" ? "today" : e.target.value === "fixed" ? new Date().toISOString().slice(0, 10) : undefined)}
                  >
                    <option value="">No limit</option>
                    <option value="today">Today</option>
                    <option value="fixed">A date…</option>
                  </Select>
                  {Boolean(f[prop]) && f[prop] !== "today" && (
                    <Input type="date" value={String(f[prop])} onChange={(e) => onProp(prop, e.target.value || undefined)} aria-label={`${prop} date`} />
                  )}
                </Field>
              ))}
            </div>
          )}
          {(field.type === "select" || field.type === "radio" || (field.type === "checkbox" && field.options)) && (
            <Field id="field-options" label="Choices">
              <OptionsEditor options={field.options ?? []} onChange={(options) => onProp("options", options)} />
            </Field>
          )}
          {field.type === "select" && (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" className="size-4 accent-primary" checked={field.multiple === true} onChange={(e) => onProp("multiple", e.target.checked || undefined)} />
              Allow several choices
            </label>
          )}
          {field.type === "checkbox" && (
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="size-4 accent-primary"
                checked={Boolean(field.options)}
                onChange={(e) => onProp("options", e.target.checked ? [{ value: "option1", label: "Option 1" }] : undefined)}
              />
              List of choices (instead of a single tick box)
            </label>
          )}
          {field.type === "file" && <NumberProp id="field-maxfiles" label="Maximum files" value={field.maxFiles} onChange={(v) => onProp("maxFiles", v)} />}
          {field.type === "group" && (
            <>
              <Field id="field-itemlabel" label="Row name">
                <Input id="field-itemlabel" value={field.itemLabel ?? ""} onChange={(e) => onProp("itemLabel", e.target.value)} placeholder="Item" />
              </Field>
              <div className="grid grid-cols-2 gap-2">
                <NumberProp id="field-minitems" label="Minimum rows" value={field.minItems} onChange={(v) => onProp("minItems", v)} />
                <NumberProp id="field-maxitems" label="Maximum rows" value={field.maxItems} onChange={(v) => onProp("maxItems", v)} />
              </div>
            </>
          )}
        </TabsContent>

        <TabsContent value="logic" className="grid gap-4 pt-3">
          <Field id="field-visible" label="Show this field only when">
            <ConditionEditor id="field-visible" value={field.visibleWhen} onChange={(v) => onProp("visibleWhen", v)} targets={fieldTargets(readable)} emptyText="Always shown." />
          </Field>
          {field.type !== "group" && (
            <Field id="field-requiredwhen" label="Also required when">
              <ConditionEditor
                id="field-requiredwhen"
                value={field.requiredWhen}
                onChange={(v) => onProp("requiredWhen", v)}
                targets={fieldTargets(readable)}
                emptyText={field.required ? "Always required (see Basics)." : "Never required by a condition."}
              />
            </Field>
          )}
          {canCalculate && (
            <Field id="field-calculate" label="Calculated value" hint="Calculated fields are read-only; the server recalculates them on submission.">
              <CalculationEditor
                id="field-calculate"
                value={"calculate" in field ? field.calculate : undefined}
                onChange={(v) => onProp("calculate", v)}
                fields={readable}
                groups={groups}
              />
            </Field>
          )}
        </TabsContent>
        {field.type !== "group" && (
          <TabsContent value="validation" className="grid gap-4 pt-3">
            {field.type === "text" && (
              <div className="grid gap-2">
                <Field id="field-pattern" label="Pattern (regular expression)" hint="e.g. ^[A-Z]{2}-\d{4}$ for a plate like AB-1234. Unsafe patterns are refused.">
                  <Input id="field-pattern" value={String(f.pattern ?? "")} onChange={(e) => onProp("pattern", e.target.value)} className="font-mono text-xs" />
                </Field>
                {Boolean(f.pattern) && (
                  <Field id="field-pattern-message" label="Message when it does not match">
                    <Input id="field-pattern-message" value={String(f.patternMessage ?? "")} onChange={(e) => onProp("patternMessage", e.target.value)} placeholder="Use the format AB-1234" />
                  </Field>
                )}
              </div>
            )}
            <div className="grid gap-2">
              <p className="text-xs font-medium text-muted-foreground">Custom checks</p>
              <RulesEditor
                field={field}
                rules={(field.rules ?? []) as Array<{ when?: Expression; assert: Expression; message: string }>}
                onChange={(rules) => onProp("rules", rules)}
                targets={fieldTargets([field, ...readable])}
              />
            </div>
          </TabsContent>
        )}
      </Tabs>
    </div>
  );
};

/** Settings for the selected section: title, description and when it appears. */
export const SectionSettings = ({
  schema,
  section,
  onChange,
  onRemove,
}: {
  schema: FormSchema;
  section: FormSection;
  onChange: (patch: Partial<FormSection>) => void;
  onRemove?: () => void;
}) => {
  const readable = schema.sections.flatMap((s) => (s.key === section.key ? [] : s.fields)).filter((f): f is LeafField => f.type !== "group");
  return (
    <div className="grid gap-3">
      <div className="flex items-center justify-between">
        <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Section</p>
        {onRemove && (
          <Button variant="ghost" size="icon-sm" className="text-danger hover:bg-danger-soft" onClick={onRemove} aria-label="Delete section">
            <Trash2 />
          </Button>
        )}
      </div>
      <Field id="section-title" label="Title">
        <Input id="section-title" value={section.title} onChange={(e) => onChange({ title: e.target.value })} />
      </Field>
      <Field id="section-description" label="Description">
        <Textarea id="section-description" value={section.description ?? ""} onChange={(e) => onChange({ description: e.target.value || undefined })} rows={2} />
      </Field>
      <Field id="section-visible" label="Show this section only when">
        <ConditionEditor id="section-visible" value={section.visibleWhen} onChange={(v) => onChange({ visibleWhen: v })} targets={fieldTargets(readable)} emptyText="Always shown." />
      </Field>
    </div>
  );
};
