import { useMemo, type ReactNode } from "react";
import { Plus, Trash2 } from "lucide-react";
import { FormRuntime, type FormField, type FormSchema, type GroupField, type LeafField } from "@claimhub/shared";
import { Button } from "@/components/ui/button";
import { Input, Label, Textarea } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { cn } from "@/lib/utils";

export type Answers = Record<string, unknown>;

export interface FormRendererProps {
  schema: FormSchema;
  answers: Answers;
  onChange: (answers: Answers) => void;
  /** Error messages keyed by answer path ("amount", "items[1].cost") */
  errors?: Record<string, string>;
  disabled?: boolean;
  /** How file fields upload (the claim page uploads to the claim; the builder preview shows a placeholder) */
  renderFile?: (field: Extract<LeafField, { type: "file" }>, value: string[], onChange: (ids: string[]) => void) => ReactNode;
}

/**
 * Renders a claim form from its JSON definition. Visibility, required-ness and
 * calculated values come from the shared FormRuntime, the same engine the
 * server validates with, so what the customer sees is what the server accepts.
 */
export const FormRenderer = ({ schema, answers, onChange, errors = {}, disabled, renderFile }: FormRendererProps) => {
  const runtime = useMemo(() => new FormRuntime(schema, answers), [schema, answers]);
  const set = (key: string, value: unknown) => onChange({ ...answers, [key]: value });

  return (
    <div className="grid gap-8">
      {errors._form && (
        <p role="alert" className="rounded-md border border-danger/40 bg-danger-soft px-3 py-2 text-sm text-danger">
          {errors._form}
        </p>
      )}
      {schema.sections
        .filter((section) => runtime.isSectionVisible(section.key))
        .map((section) => (
          <fieldset key={section.key} className="grid gap-4">
            <legend className="mb-1 text-sm font-semibold">
              {section.title}
              {section.description && <span className="mt-0.5 block text-xs font-normal text-muted-foreground">{section.description}</span>}
            </legend>
            <div className="grid gap-4 sm:grid-cols-2">
              {section.fields
                .filter((field) => runtime.isVisible(field.key))
                .map((field) =>
                  field.type === "group" ? (
                    <GroupInput
                      key={field.key}
                      field={field}
                      runtime={runtime}
                      rows={runtime.rawItems(field.key) as Answers[]}
                      onRows={(rows) => set(field.key, rows)}
                      errors={errors}
                      disabled={disabled}
                    />
                  ) : (
                    <FieldShell
                      key={field.key}
                      field={field}
                      path={field.key}
                      required={runtime.isRequired(field.key)}
                      error={errors[field.key]}
                      wide={field.type === "textarea" || field.type === "checkbox" || field.type === "radio" || field.type === "file"}
                    >
                      {field.type === "file" && renderFile ? (
                        renderFile(field, asList(answers[field.key]), (ids) => set(field.key, ids))
                      ) : (
                        <LeafInput
                          field={field}
                          id={inputId(field.key)}
                          value={hasCalculation(field) ? runtime.value(field.key) : answers[field.key]}
                          onChange={(value) => set(field.key, value)}
                          invalid={Boolean(errors[field.key])}
                          disabled={disabled}
                        />
                      )}
                    </FieldShell>
                  ),
                )}
            </div>
          </fieldset>
        ))}
    </div>
  );
};

const hasCalculation = (field: FormField) => "calculate" in field && field.calculate !== undefined;
const asList = (value: unknown) => (Array.isArray(value) ? (value as string[]) : []);

/** Ids derived from answer paths, so an error can move focus to its field. */
export const inputId = (path: string) => `field-${path.replace(/[^A-Za-z0-9_-]/g, "_")}`;

const FieldShell = ({
  field,
  path,
  required,
  error,
  wide,
  children,
}: {
  field: FormField;
  path: string;
  required: boolean;
  error?: string;
  wide?: boolean;
  children: ReactNode;
}) => {
  const id = inputId(path);
  const isCheckbox = field.type === "checkbox" && !("options" in field && field.options);
  return (
    <div className={cn("grid content-start gap-1.5", wide && "sm:col-span-2")}>
      {!isCheckbox && (
        <Label htmlFor={id} id={`${id}-label`}>
          {field.label}
          {required && <span className="ml-0.5 text-danger">*</span>}
          {hasCalculation(field) && <span className="ml-1.5 font-normal text-muted-foreground/80">(calculated)</span>}
        </Label>
      )}
      {children}
      {error ? (
        <p id={`${id}-error`} role="alert" className="text-xs text-danger">
          {error}
        </p>
      ) : field.helpText ? (
        <p className="text-xs text-muted-foreground">{field.helpText}</p>
      ) : null}
    </div>
  );
};

const LeafInput = ({
  field,
  id,
  value,
  onChange,
  invalid,
  disabled,
}: {
  field: LeafField;
  id: string;
  value: unknown;
  onChange: (value: unknown) => void;
  invalid: boolean;
  disabled?: boolean;
}) => {
  const aria = { "aria-invalid": invalid || undefined, "aria-describedby": invalid ? `${id}-error` : undefined };

  if (hasCalculation(field)) {
    const shown = value === null || value === undefined ? "—" : typeof value === "number" ? value.toLocaleString() : String(value);
    return (
      <output id={id} className="flex h-9 items-center rounded-md border border-dashed border-input bg-surface-muted px-3 text-sm font-medium">
        {shown}
        {"unit" in field && field.unit && value !== null && value !== undefined ? ` ${field.unit}` : ""}
      </output>
    );
  }

  switch (field.type) {
    case "text":
      return (
        <Input
          id={id}
          value={typeof value === "string" ? value : ""}
          onChange={(e) => onChange(e.target.value)}
          placeholder={field.placeholder}
          maxLength={field.maxLength}
          type={field.format === "email" ? "email" : field.format === "phone" ? "tel" : "text"}
          disabled={disabled}
          {...aria}
        />
      );
    case "textarea":
      return (
        <Textarea
          id={id}
          value={typeof value === "string" ? value : ""}
          onChange={(e) => onChange(e.target.value)}
          placeholder={field.placeholder}
          maxLength={field.maxLength}
          rows={4}
          disabled={disabled}
          {...aria}
        />
      );
    case "number":
      return (
        <div className="relative">
          <Input
            id={id}
            type="number"
            inputMode={field.integer ? "numeric" : "decimal"}
            value={typeof value === "number" ? value : ""}
            min={field.min}
            max={field.max}
            step={field.integer ? 1 : "any"}
            onChange={(e) => onChange(e.target.value === "" || Number.isNaN(e.target.valueAsNumber) ? null : e.target.valueAsNumber)}
            className={field.unit ? "pr-14" : undefined}
            disabled={disabled}
            {...aria}
          />
          {field.unit && <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">{field.unit}</span>}
        </div>
      );
    case "date":
      return (
        <Input
          id={id}
          type="date"
          value={typeof value === "string" ? value : ""}
          onChange={(e) => onChange(e.target.value || null)}
          max={field.maxDate === "today" ? new Date().toISOString().slice(0, 10) : field.maxDate}
          min={field.minDate === "today" ? new Date().toISOString().slice(0, 10) : field.minDate}
          disabled={disabled}
          {...aria}
        />
      );
    case "select":
      if (field.multiple) return <ChoiceList id={id} options={field.options} value={value} onChange={onChange} disabled={disabled} />;
      return (
        <Select id={id} value={typeof value === "string" ? value : ""} onChange={(e) => onChange(e.target.value || null)} disabled={disabled} {...aria}>
          <option value="">{field.placeholder ?? "Choose…"}</option>
          {field.options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </Select>
      );
    case "radio":
      return (
        <div role="radiogroup" aria-labelledby={`${id}-label`} id={id} className="flex flex-wrap gap-2">
          {field.options.map((option) => (
            <label
              key={option.value}
              className={cn(
                "flex cursor-pointer items-center gap-2 rounded-md border border-input px-3 py-2 text-sm transition-colors hover:bg-surface-muted has-[:checked]:border-primary has-[:checked]:bg-accent",
                disabled && "pointer-events-none opacity-60",
              )}
            >
              <input
                type="radio"
                name={id}
                value={option.value}
                checked={value === option.value}
                onChange={() => onChange(option.value)}
                className="accent-primary"
                disabled={disabled}
              />
              {option.label}
            </label>
          ))}
        </div>
      );
    case "checkbox":
      if (field.options) return <ChoiceList id={id} options={field.options} value={value} onChange={onChange} disabled={disabled} />;
      return (
        <label className="flex cursor-pointer items-center gap-2.5 text-sm">
          <input
            id={id}
            type="checkbox"
            checked={value === true}
            onChange={(e) => onChange(e.target.checked)}
            className="size-4 accent-primary"
            disabled={disabled}
            {...aria}
          />
          {field.label}
          {field.required && <span className="text-danger">*</span>}
        </label>
      );
    case "file":
      return <p className="text-sm text-muted-foreground">File upload</p>;
  }
};

/** Several choices as checkboxes: clearer than a multi-select on every screen size. */
const ChoiceList = ({
  id,
  options,
  value,
  onChange,
  disabled,
}: {
  id: string;
  options: Array<{ value: string; label: string }>;
  value: unknown;
  onChange: (value: unknown) => void;
  disabled?: boolean;
}) => {
  const selected = Array.isArray(value) ? (value as string[]) : [];
  return (
    <div id={id} role="group" aria-labelledby={`${id}-label`} className="flex flex-wrap gap-x-5 gap-y-2">
      {options.map((option) => (
        <label key={option.value} className="flex cursor-pointer items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={selected.includes(option.value)}
            onChange={(e) => onChange(e.target.checked ? [...selected, option.value] : selected.filter((v) => v !== option.value))}
            className="size-4 accent-primary"
            disabled={disabled}
          />
          {option.label}
        </label>
      ))}
    </div>
  );
};

/** A repeatable group (e.g. one row per damaged item), each row a small card. */
const GroupInput = ({
  field,
  runtime,
  rows,
  onRows,
  errors,
  disabled,
}: {
  field: GroupField;
  runtime: FormRuntime;
  rows: Answers[];
  onRows: (rows: Answers[]) => void;
  errors: Record<string, string>;
  disabled?: boolean;
}) => {
  const max = field.maxItems ?? 100;
  const itemLabel = field.itemLabel ?? "Item";
  const updateRow = (index: number, key: string, value: unknown) =>
    onRows(rows.map((row, i) => (i === index ? { ...(row && typeof row === "object" ? row : {}), [key]: value } : row)));

  return (
    <div className="grid gap-3 sm:col-span-2" role="group" aria-labelledby={`${inputId(field.key)}-label`}>
      <div className="flex items-center justify-between gap-2">
        <Label id={`${inputId(field.key)}-label`}>
          {field.label}
          {runtime.isRequired(field.key) && <span className="ml-0.5 text-danger">*</span>}
        </Label>
        {field.minItems ? <span className="text-xs text-muted-foreground">At least {field.minItems}</span> : null}
      </div>

      {rows.map((row, index) => (
        <div key={index} className="rounded-md border border-border bg-surface-muted/40 p-3">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-medium text-muted-foreground">
              {itemLabel} {index + 1}
            </span>
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={() => onRows(rows.filter((_, i) => i !== index))}
              aria-label={`Remove ${itemLabel.toLowerCase()} ${index + 1}`}
              disabled={disabled}
            >
              <Trash2 />
            </Button>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {field.fields
              .filter((child) => runtime.isItemVisible(field.key, index, child.key))
              .map((child) => {
                const path = `${field.key}[${index}].${child.key}`;
                return (
                  <FieldShell key={child.key} field={child} path={path} required={runtime.isItemRequired(field.key, index, child.key)} error={errors[path]}>
                    <LeafInput
                      field={child}
                      id={inputId(path)}
                      value={hasCalculation(child) ? runtime.itemValue(field.key, index, child.key) : row?.[child.key]}
                      onChange={(value) => updateRow(index, child.key, value)}
                      invalid={Boolean(errors[path])}
                      disabled={disabled}
                    />
                  </FieldShell>
                );
              })}
          </div>
        </div>
      ))}

      {errors[field.key] && (
        <p role="alert" className="text-xs text-danger">
          {errors[field.key]}
        </p>
      )}
      {rows.length < max && (
        <Button variant="outline" size="sm" className="justify-self-start" onClick={() => onRows([...rows, {}])} disabled={disabled}>
          <Plus /> Add {itemLabel.toLowerCase()}
        </Button>
      )}
    </div>
  );
};
