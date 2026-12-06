import type { FieldType, FormField, FormSchema, FormSection, LeafField, SchemaIssue } from "@claimhub/shared";

/**
 * Pure operations on a form definition. The builder UI (drag and drop, the
 * settings panel) only calls these, so every edit is a plain, testable
 * function from one schema to the next.
 */

export const FIELD_TYPE_LABELS: Record<FieldType, string> = {
  text: "Short text",
  textarea: "Long text",
  number: "Number",
  date: "Date",
  select: "Dropdown",
  radio: "Single choice",
  checkbox: "Checkbox",
  file: "File upload",
  group: "Repeatable group",
};

/** Every key in the form, group children included (keys are unique across the whole form). */
export const allKeys = (schema: FormSchema) =>
  new Set([
    ...schema.sections.map((s) => s.key),
    ...schema.sections.flatMap((s) => s.fields.flatMap((f) => [f.key, ...(f.type === "group" ? f.fields.map((c) => c.key) : [])])),
  ]);

/** A readable key from a label ("Repair estimate" → repairEstimate), made unique. */
export const keyFromLabel = (label: string, taken: Set<string>) => {
  const words = label
    .normalize("NFKD")
    .replace(/[^A-Za-z0-9 ]/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  let base = words.map((w, i) => (i === 0 ? w.toLowerCase() : w[0].toUpperCase() + w.slice(1).toLowerCase())).join("") || "field";
  if (!/^[A-Za-z]/.test(base)) base = `f${base}`;
  base = base.slice(0, 50);
  let key = base;
  for (let n = 2; taken.has(key); n++) key = `${base}${n}`;
  return key;
};

export const createField = (type: FieldType, taken: Set<string>): FormField => {
  const label = `New ${FIELD_TYPE_LABELS[type].toLowerCase()}`;
  const key = keyFromLabel(label, taken);
  const options = [
    { value: "option1", label: "Option 1" },
    { value: "option2", label: "Option 2" },
  ];
  switch (type) {
    case "select":
    case "radio":
      return { key, label, type, options };
    case "group":
      return { key, label, type, itemLabel: "Item", fields: [{ key: keyFromLabel("Description", new Set([...taken, key])), label: "Description", type: "text" }] };
    default:
      return { key, label, type } as FormField;
  }
};

export const createSection = (taken: Set<string>): FormSection => ({ key: keyFromLabel("Section", taken), title: "New section", fields: [] });

export interface FieldLocation {
  sectionIndex: number;
  fieldIndex: number;
  /** Set when the field is a child of a group */
  childIndex?: number;
}

export const locateField = (schema: FormSchema, key: string): FieldLocation | null => {
  for (const [sectionIndex, section] of schema.sections.entries()) {
    for (const [fieldIndex, field] of section.fields.entries()) {
      if (field.key === key) return { sectionIndex, fieldIndex };
      if (field.type === "group") {
        const childIndex = field.fields.findIndex((c) => c.key === key);
        if (childIndex >= 0) return { sectionIndex, fieldIndex, childIndex };
      }
    }
  }
  return null;
};

export const getField = (schema: FormSchema, key: string): FormField | null => {
  const at = locateField(schema, key);
  if (!at) return null;
  const field = schema.sections[at.sectionIndex].fields[at.fieldIndex];
  return at.childIndex === undefined ? field : field.type === "group" ? field.fields[at.childIndex] : null;
};

/** The group a child field belongs to, if any. */
export const parentGroup = (schema: FormSchema, key: string) => {
  const at = locateField(schema, key);
  if (!at || at.childIndex === undefined) return null;
  const group = schema.sections[at.sectionIndex].fields[at.fieldIndex];
  return group.type === "group" ? group : null;
};

const mapSections = (schema: FormSchema, fn: (section: FormSection, index: number) => FormSection): FormSchema => ({
  ...schema,
  sections: schema.sections.map(fn),
});

/** Replaces one field (top-level or inside a group). Returning null removes it. */
export const updateField = (schema: FormSchema, key: string, update: (field: FormField) => FormField | null): FormSchema =>
  mapSections(schema, (section) => ({
    ...section,
    fields: section.fields.flatMap((field) => {
      if (field.key === key) {
        const next = update(field);
        return next ? [next] : [];
      }
      if (field.type === "group" && field.fields.some((c) => c.key === key)) {
        return [{ ...field, fields: field.fields.flatMap((c) => (c.key === key ? [update(c) as LeafField | null].filter((x): x is LeafField => Boolean(x)) : [c])) }];
      }
      return [field];
    }),
  }));

export const removeField = (schema: FormSchema, key: string) => updateField(schema, key, () => null);

/** Properties every field must have: emptied, they stay "" (the analyzer reports them) instead of disappearing. */
const REQUIRED_PROPS = new Set(["label"]);

/** Sets or clears (undefined) one property of a field, keeping the JSON free of empty optional keys. */
export const setFieldProp = <K extends string>(schema: FormSchema, key: string, prop: K, value: unknown) =>
  updateField(schema, key, (field) => {
    const next = { ...field } as Record<string, unknown>;
    if (REQUIRED_PROPS.has(prop)) next[prop] = value ?? "";
    else if (value === undefined || value === "" || (typeof value === "number" && Number.isNaN(value))) delete next[prop];
    else next[prop] = value;
    return next as unknown as FormField;
  });

/** Renames a key everywhere it is referenced ({ var: "old" } and sum(group, "old")). */
export const renameKey = (schema: FormSchema, from: string, to: string): FormSchema => {
  const rewrite = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map(rewrite);
    if (node && typeof node === "object") {
      const record = node as Record<string, unknown>;
      if (typeof record.var === "string") return record.var === from ? { var: to } : record;
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(record)) out[k] = k === "key" && v === from ? to : rewrite(v);
      // sum(group, "field") refers to a row field by name
      if (record.op === "sum" && Array.isArray(record.args) && record.args[1] === from) (out.args as unknown[])[1] = to;
      return out;
    }
    return node;
  };
  return rewrite(schema) as FormSchema;
};

/** Inserts a top-level field into a section at a position (end when index is omitted). */
export const insertField = (schema: FormSchema, sectionKey: string, field: FormField, index?: number) =>
  mapSections(schema, (section) => {
    if (section.key !== sectionKey) return section;
    const fields = [...section.fields];
    fields.splice(index ?? fields.length, 0, field);
    return { ...section, fields };
  });

/** Moves a top-level field to another position, possibly in another section. */
export const moveField = (schema: FormSchema, key: string, toSectionKey: string, toIndex: number): FormSchema => {
  const at = locateField(schema, key);
  if (!at || at.childIndex !== undefined) return schema;
  const field = schema.sections[at.sectionIndex].fields[at.fieldIndex];
  const without = mapSections(schema, (section, i) => (i === at.sectionIndex ? { ...section, fields: section.fields.filter((f) => f.key !== key) } : section));
  return insertField(without, toSectionKey, field, toIndex);
};

/** Moves a field one place up or down within its list (keyboard-friendly alternative to dragging). */
export const nudgeField = (schema: FormSchema, key: string, delta: -1 | 1): FormSchema => {
  const at = locateField(schema, key);
  if (!at) return schema;
  const swap = <T,>(list: T[], i: number) => {
    const j = i + delta;
    if (j < 0 || j >= list.length) return list;
    const copy = [...list];
    [copy[i], copy[j]] = [copy[j], copy[i]];
    return copy;
  };
  return mapSections(schema, (section, i) => {
    if (i !== at.sectionIndex) return section;
    if (at.childIndex === undefined) return { ...section, fields: swap(section.fields, at.fieldIndex) };
    return {
      ...section,
      fields: section.fields.map((f, fi) => (fi === at.fieldIndex && f.type === "group" ? { ...f, fields: swap(f.fields, at.childIndex!) } : f)),
    };
  });
};

export const duplicateField = (schema: FormSchema, key: string): FormSchema => {
  const at = locateField(schema, key);
  const field = getField(schema, key);
  if (!at || !field || at.childIndex !== undefined) return schema;
  const taken = allKeys(schema);
  const copyKey = (k: string) => {
    const next = keyFromLabel(`${k} copy`, taken);
    taken.add(next);
    return next;
  };
  const copy = { ...field, key: copyKey(field.key), label: `${field.label} (copy)` } as FormField;
  if (copy.type === "group") copy.fields = copy.fields.map((c) => ({ ...c, key: copyKey(c.key) }));
  return insertField(schema, schema.sections[at.sectionIndex].key, copy, at.fieldIndex + 1);
};

export const addChildField = (schema: FormSchema, groupKey: string, type: Exclude<FieldType, "group">) =>
  updateField(schema, groupKey, (field) =>
    field.type === "group" ? { ...field, fields: [...field.fields, createField(type, allKeys(schema)) as LeafField] } : field,
  );

export const updateSection = (schema: FormSchema, key: string, patch: Partial<FormSection>) =>
  mapSections(schema, (section) => (section.key === key ? { ...section, ...patch } : section));

export const removeSection = (schema: FormSchema, key: string) => ({ ...schema, sections: schema.sections.filter((s) => s.key !== key) });

export const moveSection = (schema: FormSchema, key: string, delta: -1 | 1): FormSchema => {
  const i = schema.sections.findIndex((s) => s.key === key);
  const j = i + delta;
  if (i < 0 || j < 0 || j >= schema.sections.length) return schema;
  const sections = [...schema.sections];
  [sections[i], sections[j]] = [sections[j], sections[i]];
  return { ...schema, sections };
};

/**
 * Which field (or section) an analyzer issue is about, from its path
 * ("sections.0.fields.2.calculate"). Circular dependencies name their fields.
 */
export const issueTargets = (schema: FormSchema, issue: SchemaIssue): string[] => {
  if (issue.fields?.length) return issue.fields;
  const match = /^sections\.(\d+)(?:\.fields\.(\d+)(?:\.fields\.(\d+))?)?/.exec(issue.path);
  if (!match) return [];
  const section = schema.sections[Number(match[1])];
  if (!section) return [];
  if (match[2] === undefined) return [section.key];
  const field = section.fields[Number(match[2])];
  if (!field) return [];
  if (match[3] !== undefined && field.type === "group") return [field.fields[Number(match[3])]?.key].filter(Boolean) as string[];
  return [field.key];
};
