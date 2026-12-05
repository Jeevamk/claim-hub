import { buildFieldIndex, type FormSchema } from "@claimhub/shared";

export interface FieldMapping {
  amount?: string | null;
  incidentDate?: string | null;
}

const EXPECTED = {
  amount: { type: "number", label: "claim amount" },
  incidentDate: { type: "date", label: "incident date" },
} as const;

/**
 * A product says which form answers hold the claim amount and the incident
 * date (dashboards, eligibility rules and routing all need them). Checked when
 * a product is linked to a form AND when a new form version is published, so a
 * form change can never silently break a product.
 */
export const checkFieldMapping = (schema: FormSchema, mapping: FieldMapping | null | undefined): string[] => {
  const index = buildFieldIndex(schema);
  const problems: string[] = [];

  for (const [slot, expected] of Object.entries(EXPECTED) as Array<[keyof FieldMapping, (typeof EXPECTED)[keyof typeof EXPECTED]]>) {
    const key = mapping?.[slot];
    if (!key) {
      problems.push(`Choose the form field that holds the ${expected.label}`);
      continue;
    }
    const entry = index.fields.get(key);
    if (!entry) {
      problems.push(`The ${expected.label} field "${key}" does not exist in the form`);
    } else if (entry.groupKey !== null) {
      problems.push(`The ${expected.label} field "${key}" must not be inside a repeatable group`);
    } else if (entry.field.type !== expected.type) {
      problems.push(`The ${expected.label} field "${key}" must be a ${expected.type} field, not ${entry.field.type}`);
    }
  }

  return problems;
};
