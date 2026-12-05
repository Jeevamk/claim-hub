import type { FormField, FormSchema, FormSection, GroupField, LeafField } from "./schema";

export interface IndexedField {
  field: FormField;
  sectionKey: string;
  /** The repeatable group this field lives in, or null for top-level fields */
  groupKey: string | null;
  /** JSON path inside the schema, used in error messages for the builder */
  location: string;
}

export interface FieldIndex {
  fields: Map<string, IndexedField>;
  sections: Map<string, { section: FormSection; location: string }>;
  duplicates: Array<{ key: string; location: string; kind: "field" | "section" }>;
}

/**
 * Field keys are unique across the whole form, including inside groups, so a
 * variable name in an expression always points at exactly one field.
 */
export const buildFieldIndex = (schema: FormSchema): FieldIndex => {
  const fields = new Map<string, IndexedField>();
  const sections = new Map<string, { section: FormSection; location: string }>();
  const duplicates: FieldIndex["duplicates"] = [];

  const addField = (field: FormField, sectionKey: string, groupKey: string | null, location: string) => {
    if (fields.has(field.key)) {
      duplicates.push({ key: field.key, location, kind: "field" });
      return;
    }
    fields.set(field.key, { field, sectionKey, groupKey, location });
  };

  schema.sections.forEach((section, s) => {
    const sectionLocation = `sections.${s}`;
    if (sections.has(section.key)) {
      duplicates.push({ key: section.key, location: sectionLocation, kind: "section" });
    } else {
      sections.set(section.key, { section, location: sectionLocation });
    }

    section.fields.forEach((field, f) => {
      const location = `${sectionLocation}.fields.${f}`;
      addField(field, section.key, null, location);
      if (field.type === "group") {
        field.fields.forEach((child, c) => addField(child, section.key, field.key, `${location}.fields.${c}`));
      }
    });
  });

  return { fields, sections, duplicates };
};

export const isGroup = (field: FormField): field is GroupField => field.type === "group";

export const childFields = (field: FormField): LeafField[] => (isGroup(field) ? field.fields : []);
