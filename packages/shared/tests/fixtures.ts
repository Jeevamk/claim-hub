import type { Expression, FormSchema } from "../src";

export const op = (name: string, ...args: Expression[]): Expression => ({ op: name, args });
export const v = (name: string): Expression => ({ var: name });

/** A realistic vehicle claim form exercising every engine feature. */
export const vehicleClaimForm: FormSchema = {
  sections: [
    {
      key: "incident",
      title: "Incident",
      fields: [
        {
          key: "incidentType",
          label: "Incident type",
          type: "select",
          required: true,
          options: [
            { value: "collision", label: "Collision" },
            { value: "theft", label: "Theft" },
            { value: "weather", label: "Weather damage" },
          ],
        },
        {
          key: "incidentDate",
          label: "Incident date",
          type: "date",
          required: true,
          maxDate: "today",
          rules: [
            {
              assert: op("<=", op("daysBetween", v("incidentDate"), op("today")), 30),
              message: "Incidents must be reported within 30 days",
            },
          ],
        },
        {
          key: "policeReportNumber",
          label: "Police report number",
          type: "text",
          format: "alphanumeric",
          visibleWhen: op("in", v("incidentType"), ["collision", "theft"]),
          requiredWhen: op("==", v("incidentType"), "theft"),
        },
        { key: "description", label: "Description", type: "textarea", required: true, minLength: 20 },
      ],
    },
    {
      key: "damage",
      title: "Damage",
      visibleWhen: op("!=", v("incidentType"), "theft"),
      fields: [
        {
          key: "damagedItems",
          label: "Damaged items",
          type: "group",
          minItems: 1,
          maxItems: 5,
          fields: [
            { key: "itemName", label: "Item", type: "text", required: true },
            { key: "amount", label: "Repair cost", type: "number", required: true, min: 0 },
            {
              key: "receipt",
              label: "Receipt",
              type: "file",
              maxFiles: 2,
              // Receipts needed only for expensive items
              requiredWhen: op(">", v("amount"), 1000),
            },
          ],
        },
        { key: "repairTotal", label: "Repair total", type: "number", calculate: op("sum", v("damagedItems"), "amount") },
        { key: "towingCost", label: "Towing cost", type: "number", min: 0 },
      ],
    },
    {
      key: "theftDetails",
      title: "Theft details",
      visibleWhen: op("==", v("incidentType"), "theft"),
      fields: [
        {
          key: "vehicleRecovered",
          label: "Vehicle recovered",
          type: "radio",
          required: true,
          options: [
            { value: "yes", label: "Yes" },
            { value: "no", label: "No" },
          ],
        },
        { key: "vehicleValue", label: "Vehicle value", type: "number", required: true, min: 0 },
      ],
    },
    {
      key: "summary",
      title: "Summary",
      fields: [
        {
          key: "totalClaimed",
          label: "Total claimed",
          type: "number",
          calculate: op(
            "if",
            op("==", v("incidentType"), "theft"),
            v("vehicleValue"),
            op("+", op("if", op("isEmpty", v("repairTotal")), 0, v("repairTotal")), op("if", op("isEmpty", v("towingCost")), 0, v("towingCost"))),
          ),
        },
        { key: "declaration", label: "Declaration", type: "checkbox", required: true },
      ],
    },
  ],
  rules: [
    {
      when: op("not", op("isEmpty", v("totalClaimed"))),
      assert: op("<=", v("totalClaimed"), 50000),
      message: "Total claimed exceeds the policy limit of 50,000",
      field: "totalClaimed",
    },
  ],
};

export const NOW = new Date("2026-03-15T10:00:00Z");

export const validCollision = () => ({
  incidentType: "collision",
  incidentDate: "2026-03-10",
  policeReportNumber: "PR12345",
  description: "Rear-ended at a traffic light on Main Street.",
  damagedItems: [
    { itemName: "Rear bumper", amount: 800 },
    { itemName: "Tail light", amount: 1200, receipt: ["doc_1"] },
  ],
  towingCost: 150,
  declaration: true,
});
