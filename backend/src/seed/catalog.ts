import type { Expression, FormSchema, WorkflowDefinitionInput } from "@claimhub/shared";
import type { Role } from "../modules/auth/permissions";
import type { CreateProductInput } from "../modules/products/product.validation";
import type { CreateRuleInput } from "../modules/rules/businessRule.validation";

/**
 * The demo catalog: organizations, people, forms, workflows, products and
 * business rules. Everything here is plain data. The seeder pushes it through
 * the same services the API uses, so seeded data passes every real check.
 */

const op = (name: string, ...args: Expression[]): Expression => ({ op: name, args });
const v = (name: string): Expression => ({ var: name });
/** Optional inputs are empty (null) until filled in; treat them as 0 in sums. */
const orZero = (key: string) => op("if", op("isEmpty", v(key)), 0, v(key));
const options = (...values: Array<[string, string]>) => values.map(([value, label]) => ({ value, label }));

export const DEMO_PASSWORD = "Password123!";

/* ------------------------------------------------------------------------ *
 * Forms (one per product)
 * ------------------------------------------------------------------------ */

const motorForm: FormSchema = {
  sections: [
    {
      key: "incident",
      title: "About the incident",
      fields: [
        { key: "incidentDate", label: "Date of incident", type: "date", required: true, maxDate: "today" },
        {
          key: "incidentType",
          label: "What happened?",
          type: "select",
          required: true,
          options: options(["collision", "Collision"], ["theft", "Theft"], ["vandalism", "Vandalism"], ["weather", "Storm or flood"]),
        },
        { key: "location", label: "Where did it happen?", type: "text", required: true, maxLength: 200 },
        {
          key: "policeReportNumber",
          label: "Police report number",
          type: "text",
          helpText: "Required for theft",
          visibleWhen: op("in", v("incidentType"), ["theft", "vandalism"]),
          requiredWhen: op("==", v("incidentType"), "theft"),
        },
        { key: "otherPartyInvolved", label: "Was another vehicle involved?", type: "checkbox" },
        {
          key: "otherPartyPlate",
          label: "Other vehicle's plate number",
          type: "text",
          visibleWhen: v("otherPartyInvolved"),
          requiredWhen: v("otherPartyInvolved"),
          maxLength: 20,
        },
      ],
    },
    {
      key: "costs",
      title: "Costs",
      fields: [
        { key: "repairEstimate", label: "Repair estimate", type: "number", required: true, min: 0, unit: "USD" },
        { key: "towingCost", label: "Towing and storage", type: "number", min: 0, unit: "USD" },
        {
          key: "claimAmount",
          label: "Total claimed",
          type: "number",
          unit: "USD",
          calculate: op("+", v("repairEstimate"), orZero("towingCost")),
        },
        { key: "description", label: "Describe what happened", type: "textarea", required: true, minLength: 20, maxLength: 2000 },
      ],
    },
  ],
};

/** Version 2 of the motor form: published part-way through the demo history. */
export const motorFormV2: FormSchema = {
  sections: [
    {
      ...motorForm.sections[0],
      fields: [
        ...motorForm.sections[0].fields,
        {
          key: "vehicleDrivable",
          label: "Can the vehicle still be driven?",
          type: "radio",
          required: true,
          options: options(["yes", "Yes"], ["no", "No"]),
        },
      ],
    },
    motorForm.sections[1],
  ],
};

const homeForm: FormSchema = {
  sections: [
    {
      key: "incident",
      title: "What happened",
      fields: [
        { key: "incidentDate", label: "Date of damage", type: "date", required: true, maxDate: "today" },
        {
          key: "cause",
          label: "Cause of damage",
          type: "radio",
          required: true,
          options: options(["fire", "Fire"], ["water", "Water leak"], ["storm", "Storm"], ["burglary", "Burglary"]),
        },
        {
          key: "policeReportNumber",
          label: "Police report number",
          type: "text",
          visibleWhen: op("==", v("cause"), "burglary"),
          requiredWhen: op("==", v("cause"), "burglary"),
        },
        { key: "description", label: "Describe the damage", type: "textarea", required: true, minLength: 20, maxLength: 2000 },
      ],
    },
    {
      key: "items",
      title: "Damaged items",
      fields: [
        {
          key: "damagedItems",
          label: "Damaged items",
          type: "group",
          itemLabel: "Item",
          minItems: 1,
          maxItems: 20,
          fields: [
            { key: "item", label: "Item", type: "text", required: true, maxLength: 120 },
            { key: "cost", label: "Replacement or repair cost", type: "number", required: true, min: 0 },
          ],
        },
        { key: "claimAmount", label: "Total claimed", type: "number", unit: "USD", calculate: op("sum", v("damagedItems"), "cost") },
      ],
    },
  ],
};

const travelForm: FormSchema = {
  sections: [
    {
      key: "trip",
      title: "Your trip",
      fields: [
        { key: "tripStart", label: "Trip start", type: "date", required: true },
        {
          key: "tripEnd",
          label: "Trip end",
          type: "date",
          required: true,
          rules: [{ assert: op(">=", v("tripEnd"), v("tripStart")), message: "The trip must end after it starts" }],
        },
        { key: "tripDays", label: "Trip length (days)", type: "number", calculate: op("+", op("daysBetween", v("tripStart"), v("tripEnd")), 1) },
      ],
    },
    {
      key: "claim",
      title: "Your claim",
      fields: [
        {
          key: "claimType",
          label: "Type of claim",
          type: "select",
          required: true,
          options: options(["medical", "Medical emergency"], ["cancellation", "Trip cancellation"], ["baggage", "Lost or damaged baggage"], ["delay", "Travel delay"]),
        },
        {
          key: "incidentDate",
          label: "Date of incident",
          type: "date",
          required: true,
          maxDate: "today",
          rules: [
            {
              when: op("!=", v("claimType"), "cancellation"),
              assert: op("and", op(">=", v("incidentDate"), v("tripStart")), op("<=", v("incidentDate"), v("tripEnd"))),
              message: "The incident must have happened during the trip",
            },
          ],
        },
        {
          key: "delayHours",
          label: "Length of delay (hours)",
          type: "number",
          integer: true,
          min: 1,
          visibleWhen: op("==", v("claimType"), "delay"),
          requiredWhen: op("==", v("claimType"), "delay"),
        },
        {
          key: "expenses",
          label: "Expenses",
          type: "group",
          itemLabel: "Expense",
          minItems: 1,
          maxItems: 20,
          fields: [
            { key: "expense", label: "What for", type: "text", required: true, maxLength: 120 },
            { key: "amount", label: "Amount", type: "number", required: true, min: 0 },
          ],
        },
        { key: "claimAmount", label: "Total claimed", type: "number", unit: "USD", calculate: op("sum", v("expenses"), "amount") },
        { key: "details", label: "Anything else we should know?", type: "textarea", maxLength: 2000 },
      ],
    },
  ],
};

const healthForm: FormSchema = {
  sections: [
    {
      key: "treatment",
      title: "Treatment",
      fields: [
        { key: "treatmentDate", label: "Date of treatment", type: "date", required: true, maxDate: "today" },
        {
          key: "treatmentType",
          label: "Type of treatment",
          type: "select",
          required: true,
          options: options(["outpatient", "Outpatient visit"], ["inpatient", "Hospital stay"], ["dental", "Dental"], ["pharmacy", "Prescription medicine"]),
        },
        { key: "providerName", label: "Doctor, clinic or hospital", type: "text", required: true, maxLength: 200 },
        {
          key: "nightsInHospital",
          label: "Nights in hospital",
          type: "number",
          integer: true,
          min: 1,
          visibleWhen: op("==", v("treatmentType"), "inpatient"),
          requiredWhen: op("==", v("treatmentType"), "inpatient"),
        },
        { key: "diagnosis", label: "Diagnosis or reason for treatment", type: "textarea", required: true, maxLength: 2000 },
      ],
    },
    {
      key: "costs",
      title: "Costs",
      fields: [
        { key: "billAmount", label: "Total bill", type: "number", required: true, min: 0, unit: "USD" },
        { key: "coveredByOtherInsurer", label: "Did another insurer pay part of this bill?", type: "checkbox" },
        {
          key: "otherInsurerPaid",
          label: "Amount paid by the other insurer",
          type: "number",
          min: 0,
          visibleWhen: v("coveredByOtherInsurer"),
          requiredWhen: v("coveredByOtherInsurer"),
          rules: [{ assert: op("<=", v("otherInsurerPaid"), v("billAmount")), message: "Cannot be more than the total bill" }],
        },
        {
          key: "claimAmount",
          label: "Amount claimed",
          type: "number",
          unit: "USD",
          calculate: op("-", v("billAmount"), orZero("otherInsurerPaid")),
        },
      ],
    },
  ],
};

const thirdPartyForm: FormSchema = {
  sections: [
    {
      key: "accident",
      title: "The accident",
      fields: [
        { key: "incidentDate", label: "Date of accident", type: "date", required: true, maxDate: "today" },
        { key: "location", label: "Location", type: "text", required: true, maxLength: 200 },
        { key: "description", label: "What happened?", type: "textarea", required: true, minLength: 20, maxLength: 2000 },
      ],
    },
    {
      key: "thirdParty",
      title: "The other party",
      fields: [
        { key: "thirdPartyName", label: "Name", type: "text", required: true, maxLength: 120 },
        { key: "thirdPartyPlate", label: "Plate number", type: "text", required: true, maxLength: 20 },
        { key: "thirdPartyInsurer", label: "Their insurer (if known)", type: "text", maxLength: 120 },
        { key: "injuries", label: "Was anyone injured?", type: "checkbox" },
        {
          key: "injuryDetails",
          label: "Describe the injuries",
          type: "textarea",
          visibleWhen: v("injuries"),
          requiredWhen: v("injuries"),
          maxLength: 2000,
        },
        { key: "claimAmount", label: "Amount claimed", type: "number", required: true, min: 1, unit: "USD" },
      ],
    },
  ],
};

/* ------------------------------------------------------------------------ *
 * Workflows (one per product)
 * ------------------------------------------------------------------------ */

const needsSenior = op("or", op("contains", v("claim.flags"), "senior_approval"), op(">", v("claim.amount"), 10000));
const documentsVerified = {
  condition: v("claim.allDocumentsVerified"),
  message: "Verify every required document before approving",
};

const motorWorkflow: WorkflowDefinitionInput = {
  entry: [{ to: "triage" }],
  stages: [
    {
      key: "triage",
      name: "Officer review",
      description: "Check the policy, the documents and the repair estimate",
      assigneeRoles: ["claims_officer"],
      approveWhen: documentsVerified,
      onApprove: [{ when: needsSenior, to: "senior", label: "High value or flagged" }, { to: "approved" }],
      slaHours: 24,
      escalation: { afterHours: 48, toRoles: ["reviewer"] },
    },
    {
      key: "senior",
      name: "Senior approval",
      description: "Two reviewers must approve high-value claims",
      assigneeRoles: ["reviewer"],
      requiredApprovals: 2,
      onApprove: [{ to: "approved" }],
      slaHours: 48,
    },
  ],
};

const homeWorkflow: WorkflowDefinitionInput = {
  // Small claims with verified documents are approved straight away
  entry: [{ when: op("<=", v("claim.amount"), 500), to: "approved", label: "Small claim fast track" }, { to: "assessment" }],
  stages: [
    {
      key: "assessment",
      name: "Damage assessment",
      assigneeRoles: ["claims_officer"],
      approveWhen: documentsVerified,
      onApprove: [{ to: "review" }],
      slaHours: 48,
      escalation: { afterHours: 72, toRoles: ["reviewer"] },
    },
    {
      key: "review",
      name: "Final review",
      assigneeRoles: ["reviewer"],
      onApprove: [{ to: "approved" }],
      rejection: { allowed: true, requireReason: true },
      slaHours: 48,
    },
  ],
};

const travelWorkflow: WorkflowDefinitionInput = {
  entry: [{ to: "review" }],
  stages: [
    {
      key: "review",
      name: "Claim review",
      assigneeRoles: ["claims_officer"],
      approveWhen: documentsVerified,
      onApprove: [{ when: op(">", v("claim.amount"), 3000), to: "senior", label: "Over 3,000" }, { to: "approved" }],
      slaHours: 12,
      escalation: { afterHours: 24, toRoles: ["reviewer"] },
    },
    { key: "senior", name: "Senior approval", assigneeRoles: ["reviewer"], onApprove: [{ to: "approved" }], slaHours: 24 },
  ],
};

const healthWorkflow: WorkflowDefinitionInput = {
  entry: [{ to: "triage" }],
  stages: [
    {
      key: "triage",
      name: "Claim intake",
      assigneeRoles: ["claims_officer"],
      approveWhen: documentsVerified,
      onApprove: [{ to: "medical" }],
      slaHours: 24,
      escalation: { afterHours: 48, toRoles: ["reviewer"] },
    },
    {
      key: "medical",
      name: "Medical review",
      assigneeRoles: ["reviewer"],
      onApprove: [{ when: op(">", v("claim.amount"), 5000), to: "senior", label: "Over 5,000" }, { to: "approved" }],
      canRequestInfo: true,
      slaHours: 72,
    },
    {
      key: "senior",
      name: "Second medical opinion",
      assigneeRoles: ["reviewer"],
      onApprove: [{ to: "approved" }],
      slaHours: 72,
    },
  ],
};

const thirdPartyWorkflow: WorkflowDefinitionInput = {
  entry: [{ to: "triage" }],
  stages: [
    {
      key: "triage",
      name: "Officer review",
      assigneeRoles: ["claims_officer"],
      onApprove: [{ when: needsSenior, to: "senior", label: "High value or flagged" }, { to: "approved" }],
      slaHours: 24,
      escalation: { afterHours: 48, toRoles: ["reviewer"] },
    },
    { key: "senior", name: "Senior approval", assigneeRoles: ["reviewer"], requiredApprovals: 2, onApprove: [{ to: "approved" }] },
  ],
};

/** Version 2 tightens the third-party workflow: documents must be verified first. */
export const thirdPartyWorkflowV2: WorkflowDefinitionInput = {
  ...thirdPartyWorkflow,
  stages: [{ ...thirdPartyWorkflow.stages[0], approveWhen: documentsVerified }, thirdPartyWorkflow.stages[1]],
};

/* ------------------------------------------------------------------------ *
 * Products
 * ------------------------------------------------------------------------ */

type ProductInput = Omit<CreateProductInput, "formId" | "workflowId" | "fieldMapping">;

export interface ProductSeed {
  product: ProductInput;
  form: { name: string; description: string; schema: FormSchema };
  workflow: { name: string; description: string; definition: WorkflowDefinitionInput };
  incidentDateField: string;
}

const photos = ["image/jpeg", "image/png", "image/webp"] as const;

export const PRODUCTS = {
  motor: {
    product: {
      name: "Motor Comprehensive",
      code: "NW-MOTOR",
      insuranceType: "vehicle",
      description: "Accidental damage, theft and weather damage to private cars.",
      coverage: { currency: "USD", maxClaimAmount: 40000, deductible: 250, claimWindowDays: 30 },
      requiredDocuments: [
        { key: "damage_photos", label: "Photos of the damage", acceptedTypes: [...photos], mandatory: true },
        { key: "repair_estimate", label: "Repair estimate", acceptedTypes: ["application/pdf"], mandatory: true },
        {
          key: "police_report",
          label: "Police report",
          acceptedTypes: ["application/pdf"],
          mandatory: false,
          requiredWhen: op("==", v("answers.incidentType"), "theft"),
        },
      ],
    },
    form: { name: "Motor claim", description: "Claim form for private car damage and theft", schema: motorForm },
    workflow: { name: "Motor approval", description: "Officer review, then two reviewers above 10,000", definition: motorWorkflow },
    incidentDateField: "incidentDate",
  },
  home: {
    product: {
      name: "Home Shield",
      code: "NW-HOME",
      insuranceType: "property",
      description: "Buildings and contents cover for homeowners.",
      coverage: { currency: "USD", maxClaimAmount: 75000, deductible: 500, claimWindowDays: 60 },
      requiredDocuments: [
        { key: "damage_photos", label: "Photos of the damage", acceptedTypes: [...photos], mandatory: true },
        { key: "receipts", label: "Receipts or valuations", acceptedTypes: ["application/pdf", ...photos], mandatory: true },
      ],
    },
    form: { name: "Home damage claim", description: "Claim form for damage to buildings and contents", schema: homeForm },
    workflow: { name: "Home approval", description: "Fast track under 500, otherwise assessment and review", definition: homeWorkflow },
    incidentDateField: "incidentDate",
  },
  travel: {
    product: {
      name: "Travel Guard",
      code: "HB-TRAVEL",
      insuranceType: "travel",
      description: "Medical emergencies, cancellations, baggage and delays abroad.",
      coverage: { currency: "USD", maxClaimAmount: 15000, deductible: 50, claimWindowDays: 90 },
      requiredDocuments: [
        { key: "receipts", label: "Receipts", acceptedTypes: ["application/pdf", ...photos], mandatory: true },
        {
          key: "booking",
          label: "Booking confirmation",
          acceptedTypes: ["application/pdf"],
          mandatory: false,
          requiredWhen: op("==", v("answers.claimType"), "cancellation"),
        },
      ],
    },
    form: { name: "Travel claim", description: "Claim form for trips abroad", schema: travelForm },
    workflow: { name: "Travel approval", description: "Single review, senior approval above 3,000", definition: travelWorkflow },
    incidentDateField: "incidentDate",
  },
  health: {
    product: {
      name: "Health Plus",
      code: "HB-HEALTH",
      insuranceType: "health",
      description: "Outpatient, hospital, dental and prescription cover.",
      coverage: { currency: "USD", maxClaimAmount: 50000, deductible: 0, claimWindowDays: 180 },
      requiredDocuments: [
        { key: "medical_bill", label: "Itemised medical bill", acceptedTypes: ["application/pdf"], mandatory: true },
        {
          key: "discharge_summary",
          label: "Hospital discharge summary",
          acceptedTypes: ["application/pdf"],
          mandatory: false,
          requiredWhen: op("==", v("answers.treatmentType"), "inpatient"),
        },
      ],
    },
    form: { name: "Health claim", description: "Claim form for medical expenses", schema: healthForm },
    workflow: { name: "Health approval", description: "Intake, medical review, second opinion above 5,000", definition: healthWorkflow },
    incidentDateField: "treatmentDate",
  },
  thirdParty: {
    product: {
      name: "Motor Third Party",
      code: "SM-3RDPARTY",
      insuranceType: "vehicle",
      description: "Liability cover for damage and injury caused to others.",
      coverage: { currency: "USD", maxClaimAmount: 100000, deductible: 0, claimWindowDays: 30 },
      requiredDocuments: [{ key: "accident_photos", label: "Photos of the accident", acceptedTypes: [...photos], mandatory: true }],
    },
    form: { name: "Third party claim", description: "Claim form for damage caused to others", schema: thirdPartyForm },
    workflow: { name: "Third party approval", description: "Officer review, two reviewers when flagged", definition: thirdPartyWorkflow },
    incidentDateField: "incidentDate",
  },
} satisfies Record<string, ProductSeed>;

export type ProductKey = keyof typeof PRODUCTS;

/* ------------------------------------------------------------------------ *
 * Organizations and people
 * ------------------------------------------------------------------------ */

export interface PersonSeed {
  name: string;
  email: string;
  role: Exclude<Role, "super_admin">;
}

export interface OrganizationSeed {
  name: string;
  slug: string;
  contactEmail: string;
  people: PersonSeed[];
  products: ProductKey[];
  rules: Array<Omit<CreateRuleInput, "productIds"> & { products: ProductKey[] }>;
  /** Share of the 100 demo claims */
  claims: number;
}

export const SUPER_ADMIN = { name: "Platform Admin", email: "superadmin@claimhub.test" };

export const ORGANIZATIONS: OrganizationSeed[] = [
  {
    name: "Northwind Insurance",
    slug: "northwind",
    contactEmail: "claims@northwind.test",
    people: [
      { name: "Olivia Bennett", email: "admin@northwind.test", role: "org_admin" },
      { name: "Marcus Reid", email: "officer@northwind.test", role: "claims_officer" },
      { name: "Priya Nair", email: "officer2@northwind.test", role: "claims_officer" },
      { name: "Daniel Okafor", email: "reviewer@northwind.test", role: "reviewer" },
      { name: "Sofia Marin", email: "reviewer2@northwind.test", role: "reviewer" },
      { name: "James Carter", email: "customer@northwind.test", role: "customer" },
      { name: "Emma Lindqvist", email: "customer2@northwind.test", role: "customer" },
    ],
    products: ["motor", "home"],
    rules: [
      {
        name: "High-value claims need senior approval",
        description: "Claims above 15,000 are flagged for two reviewers and handled first",
        condition: op(">", v("claim.amount"), 15000),
        actions: [
          { type: "add_flag", flag: "senior_approval" },
          { type: "set_priority", priority: "high" },
        ],
        products: ["motor", "home"],
        order: 10,
      },
      {
        name: "Late filing check",
        description: "Claims filed more than 20 days after the incident get an extra look",
        condition: op(">", v("claim.daysSinceIncident"), 20),
        actions: [{ type: "add_flag", flag: "late_filing" }],
        products: ["motor", "home"],
        order: 20,
      },
      {
        name: "Fire damage needs a fire service report",
        condition: op("==", v("answers.cause"), "fire"),
        actions: [
          { type: "require_document", documentKey: "fire_report", documentLabel: "Fire service report" },
          { type: "set_priority", priority: "urgent" },
        ],
        products: ["home"],
        order: 30,
      },
    ],
    claims: 40,
  },
  {
    name: "Harbor Mutual",
    slug: "harbor",
    contactEmail: "claims@harbor.test",
    people: [
      { name: "Grace Liu", email: "admin@harbor.test", role: "org_admin" },
      { name: "Tomás Herrera", email: "officer@harbor.test", role: "claims_officer" },
      { name: "Aisha Rahman", email: "reviewer@harbor.test", role: "reviewer" },
      { name: "Noah Fischer", email: "reviewer2@harbor.test", role: "reviewer" },
      { name: "Lucas Moreau", email: "customer@harbor.test", role: "customer" },
      { name: "Hannah Kim", email: "customer2@harbor.test", role: "customer" },
    ],
    products: ["travel", "health"],
    rules: [
      {
        name: "Medical emergencies abroad are urgent",
        condition: op("==", v("answers.claimType"), "medical"),
        actions: [{ type: "set_priority", priority: "urgent" }],
        products: ["travel"],
        order: 10,
      },
      {
        name: "Hospital stays are high priority",
        condition: op("==", v("answers.treatmentType"), "inpatient"),
        actions: [{ type: "set_priority", priority: "high" }],
        products: ["health"],
        order: 20,
      },
    ],
    claims: 35,
  },
  {
    name: "Summit Assurance",
    slug: "summit",
    contactEmail: "claims@summit.test",
    people: [
      { name: "Robert Hale", email: "admin@summit.test", role: "org_admin" },
      { name: "Chloe Dubois", email: "officer@summit.test", role: "claims_officer" },
      { name: "Ethan Brooks", email: "reviewer@summit.test", role: "reviewer" },
      { name: "Mia Rossi", email: "reviewer2@summit.test", role: "reviewer" },
      { name: "Oliver Grant", email: "customer@summit.test", role: "customer" },
      { name: "Zara Ahmed", email: "customer2@summit.test", role: "customer" },
    ],
    products: ["thirdParty"],
    rules: [
      {
        name: "Injury claims need senior approval",
        condition: v("answers.injuries"),
        actions: [
          { type: "add_flag", flag: "senior_approval" },
          { type: "set_priority", priority: "high" },
        ],
        products: ["thirdParty"],
        order: 10,
      },
    ],
    claims: 25,
  },
];
