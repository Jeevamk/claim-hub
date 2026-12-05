import { z } from "zod";
import type { Expression } from "../expressions/types";

/**
 * A claim form is stored as this JSON document. The same definition drives the
 * drag-and-drop builder, the renderer and both client and server validation:
 * there is no hand-written form per insurance product.
 */

const literal = z.union([z.string(), z.number(), z.boolean(), z.null()]);

// Shape only; operators, arity and limits are checked by validateExpression.
export const expressionSchema: z.ZodType<Expression> = z.lazy(() =>
  z.union([
    literal,
    z.array(literal),
    z.object({ var: z.string() }).strict(),
    z.object({ op: z.string(), args: z.array(expressionSchema) }).strict(),
  ]),
);

const RESERVED_KEYS = ["__proto__", "prototype", "constructor", "_form"];

export const fieldKeySchema = z
  .string()
  .regex(/^[A-Za-z][A-Za-z0-9_]{0,63}$/, "Keys start with a letter and use letters, numbers or _")
  .refine((key) => !RESERVED_KEYS.includes(key), { message: "This key is reserved" });

const optionSchema = z.object({
  value: z.string().trim().min(1).max(100),
  label: z.string().trim().min(1).max(200),
});

/** A custom check on one field, e.g. assert repairCost <= vehicleValue. */
export const fieldRuleSchema = z.object({
  when: expressionSchema.optional(),
  assert: expressionSchema,
  message: z.string().trim().min(1).max(200),
});

const dateBoundSchema = z.union([z.literal("today"), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)]);

const baseField = {
  key: fieldKeySchema,
  label: z.string().trim().min(1).max(200),
  helpText: z.string().max(500).optional(),
  required: z.boolean().optional(),
  /** Required only when this condition holds (e.g. police report when type = theft) */
  requiredWhen: expressionSchema.optional(),
  /** Shown (and submitted) only when this condition holds */
  visibleWhen: expressionSchema.optional(),
  rules: z.array(fieldRuleSchema).max(20).optional(),
};

const textField = z.object({
  ...baseField,
  type: z.literal("text"),
  placeholder: z.string().max(200).optional(),
  minLength: z.number().int().min(0).max(10_000).optional(),
  maxLength: z.number().int().min(1).max(10_000).optional(),
  format: z.enum(["email", "phone", "alphanumeric"]).optional(),
  pattern: z.string().max(100).optional(),
  patternMessage: z.string().max(200).optional(),
  calculate: expressionSchema.optional(),
});

const textareaField = z.object({
  ...baseField,
  type: z.literal("textarea"),
  placeholder: z.string().max(200).optional(),
  minLength: z.number().int().min(0).max(10_000).optional(),
  maxLength: z.number().int().min(1).max(10_000).optional(),
});

const numberField = z.object({
  ...baseField,
  type: z.literal("number"),
  min: z.number().optional(),
  max: z.number().optional(),
  integer: z.boolean().optional(),
  unit: z.string().max(20).optional(),
  /** Calculated fields are read-only and computed from other answers */
  calculate: expressionSchema.optional(),
});

const dateField = z.object({
  ...baseField,
  type: z.literal("date"),
  minDate: dateBoundSchema.optional(),
  maxDate: dateBoundSchema.optional(),
  calculate: expressionSchema.optional(),
});

const selectField = z.object({
  ...baseField,
  type: z.literal("select"),
  options: z.array(optionSchema).min(1).max(200),
  multiple: z.boolean().optional(),
  placeholder: z.string().max(200).optional(),
});

const radioField = z.object({
  ...baseField,
  type: z.literal("radio"),
  options: z.array(optionSchema).min(1).max(50),
});

/** Without options: a single yes/no box. With options: pick any number. */
const checkboxField = z.object({
  ...baseField,
  type: z.literal("checkbox"),
  options: z.array(optionSchema).min(1).max(50).optional(),
});

/** The value is a list of uploaded document ids; files are validated on upload. */
const fileField = z.object({
  ...baseField,
  type: z.literal("file"),
  accept: z.array(z.string().max(100)).max(20).optional(),
  maxFiles: z.number().int().min(1).max(20).optional(),
  maxSizeMb: z.number().min(0.1).max(25).optional(),
});

export const leafFieldSchema = z.discriminatedUnion("type", [
  textField,
  textareaField,
  numberField,
  dateField,
  selectField,
  radioField,
  checkboxField,
  fileField,
]);

/** Repeatable group, e.g. one row per damaged item. One level deep by design. */
const groupField = z.object({
  ...baseField,
  type: z.literal("group"),
  fields: z.array(leafFieldSchema).min(1).max(50),
  minItems: z.number().int().min(0).max(100).optional(),
  maxItems: z.number().int().min(1).max(100).optional(),
  itemLabel: z.string().max(100).optional(),
});

export const fieldSchema = z.discriminatedUnion("type", [
  textField,
  textareaField,
  numberField,
  dateField,
  selectField,
  radioField,
  checkboxField,
  fileField,
  groupField,
]);

export const sectionSchema = z.object({
  key: fieldKeySchema,
  title: z.string().trim().min(1).max(200),
  description: z.string().max(1000).optional(),
  /** Branching: a whole section appears only for matching earlier answers */
  visibleWhen: expressionSchema.optional(),
  fields: z.array(fieldSchema).max(100),
});

/** A check across fields, e.g. incidentDate <= reportedDate. */
export const formRuleSchema = z.object({
  when: expressionSchema.optional(),
  assert: expressionSchema,
  message: z.string().trim().min(1).max(200),
  /** Field to attach the error to; defaults to the whole form */
  field: fieldKeySchema.optional(),
});

export const formSchemaDefinition = z.object({
  sections: z.array(sectionSchema).min(1).max(30),
  rules: z.array(formRuleSchema).max(50).optional(),
});

export type FieldOption = z.infer<typeof optionSchema>;
export type FieldRule = z.infer<typeof fieldRuleSchema>;
export type LeafField = z.infer<typeof leafFieldSchema>;
export type GroupField = z.infer<typeof groupField>;
export type FormField = z.infer<typeof fieldSchema>;
export type FieldType = FormField["type"];
export type FormSection = z.infer<typeof sectionSchema>;
export type FormRule = z.infer<typeof formRuleSchema>;
export type FormSchema = z.infer<typeof formSchemaDefinition>;

export const FIELD_TYPES: readonly FieldType[] = [
  "text",
  "textarea",
  "number",
  "date",
  "select",
  "radio",
  "checkbox",
  "file",
  "group",
];

export const hasCalculation = (field: FormField): field is FormField & { calculate: Expression } =>
  "calculate" in field && field.calculate !== undefined;
