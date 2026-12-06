import { useMemo } from "react";
import { FormRuntime, type FormField, type FormSchema, type LeafField } from "@claimhub/shared";
import { formatDate } from "@/lib/utils";

/**
 * The claim's answers laid out by its own pinned form version, using the same
 * engine as validation: hidden fields stay hidden and calculated values are
 * recomputed, so staff see exactly what the customer saw.
 */
export const ClaimAnswers = ({ schema, answers }: { schema: FormSchema; answers: Record<string, unknown> }) => {
  const runtime = useMemo(() => new FormRuntime(schema, answers), [schema, answers]);

  const sections = schema.sections.filter((section) => runtime.isSectionVisible(section.key));
  if (!sections.length) return <p className="text-sm text-muted-foreground">No answers yet.</p>;

  return (
    <div className="grid gap-6">
      {sections.map((section) => {
        const fields = section.fields.filter((field) => runtime.isVisible(field.key));
        return (
          <section key={section.key}>
            <h3 className="mb-3 text-xs font-medium uppercase tracking-wider text-muted-foreground">{section.title}</h3>
            <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
              {fields.map((field) =>
                field.type === "group" ? (
                  <div key={field.key} className="sm:col-span-2">
                    <dt className="mb-1.5 text-xs text-muted-foreground">{field.label}</dt>
                    <dd>
                      <GroupTable field={field} runtime={runtime} />
                    </dd>
                  </div>
                ) : (
                  <div key={field.key} className={field.type === "textarea" ? "sm:col-span-2" : undefined}>
                    <dt className="text-xs text-muted-foreground">{field.label}</dt>
                    <dd className="mt-0.5 whitespace-pre-line break-words">{display(field, runtime.value(field.key))}</dd>
                  </div>
                ),
              )}
            </dl>
          </section>
        );
      })}
    </div>
  );
};

const GroupTable = ({ field, runtime }: { field: Extract<FormField, { type: "group" }>; runtime: FormRuntime }) => {
  const rows = runtime.rawItems(field.key);
  if (!rows.length) return <span className="text-muted-foreground">None</span>;
  return (
    <div className="overflow-x-auto rounded-md border border-border">
      <table className="w-full text-sm">
        <thead className="bg-surface-muted">
          <tr>
            {field.fields.map((child) => (
              <th key={child.key} className="px-3 py-2 text-left text-xs font-medium text-muted-foreground">
                {child.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((_, index) => (
            <tr key={index} className="border-t border-border">
              {field.fields.map((child) => (
                <td key={child.key} className="px-3 py-2">
                  {runtime.isItemVisible(field.key, index, child.key) ? display(child, runtime.itemValue(field.key, index, child.key)) : "—"}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};

/** One answer in words: option labels instead of codes, dates and units formatted. */
export const display = (field: LeafField, value: unknown): string => {
  if (value === null || value === undefined || value === "" || (Array.isArray(value) && value.length === 0)) {
    return field.type === "checkbox" && !field.options ? "No" : "—";
  }
  switch (field.type) {
    case "number":
      return `${typeof value === "number" ? value.toLocaleString() : String(value)}${field.unit ? ` ${field.unit}` : ""}`;
    case "date":
      return formatDate(String(value));
    case "select":
    case "radio":
    case "checkbox": {
      if (field.type === "checkbox" && !field.options) return value ? "Yes" : "No";
      const options = "options" in field ? (field.options ?? []) : [];
      const label = (v: unknown) => options.find((o) => o.value === v)?.label ?? String(v);
      return Array.isArray(value) ? value.map(label).join(", ") : label(value);
    }
    case "file":
      return Array.isArray(value) ? `${value.length} file(s), see documents` : "—";
    default:
      return String(value);
  }
};
