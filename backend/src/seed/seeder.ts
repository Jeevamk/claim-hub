import fs from "node:fs/promises";
import path from "node:path";
import bcrypt from "bcryptjs";
import mongoose, { type Types } from "mongoose";
import { addDays, toIsoDate } from "@claimhub/shared";
import { env } from "../config/env";
import { runAsSystem, runInOrganization } from "../context/requestContext";
import { AuditLog } from "../modules/audit/audit.model";
import type { Role } from "../modules/auth/permissions";
import { applyClaimAction, assignClaim, escalateOverdueClaims } from "../modules/claims/claim.actions";
import type { ClaimActor } from "../modules/claims/claim.helpers";
import { Claim } from "../modules/claims/claim.model";
import * as claimService from "../modules/claims/claim.service";
import { ClaimDocument } from "../modules/documents/document.model";
import * as documentService from "../modules/documents/document.service";
import { Form, FormVersion } from "../modules/forms/form.model";
import * as formService from "../modules/forms/form.service";
import { Notification } from "../modules/notifications/notification.model";
import { Organization } from "../modules/organizations/organization.model";
import { Policy } from "../modules/policies/policy.model";
import * as policyService from "../modules/policies/policy.service";
import { createPolicySchema } from "../modules/policies/policy.validation";
import { Product } from "../modules/products/product.model";
import * as productService from "../modules/products/product.service";
import { createProductSchema } from "../modules/products/product.validation";
import { BusinessRule } from "../modules/rules/businessRule.model";
import * as ruleService from "../modules/rules/businessRule.service";
import { createRuleSchema } from "../modules/rules/businessRule.validation";
import { User } from "../modules/users/user.model";
import { Workflow, WorkflowVersion } from "../modules/workflows/workflow.model";
import * as workflowService from "../modules/workflows/workflow.service";
import {
  DEMO_PASSWORD,
  motorFormV2,
  ORGANIZATIONS,
  PRODUCTS,
  SUPER_ADMIN,
  thirdPartyWorkflowV2,
  type OrganizationSeed,
  type ProductKey,
} from "./catalog";
import { createRandom, sampleAmount, sampleClaim, type Random, type SampleDocument } from "./sampleAnswers";
import { samplePdf, samplePng } from "./sampleFiles";

/**
 * Builds the demo data set. Every claim goes through the real services
 * (draft, uploads, submission, workflow actions), so validation, eligibility,
 * business rules, routing, audit trails and notifications are all genuine.
 *
 * The services stamp records with the current time. To give the demo a
 * believable history, each step runs with a simulated "now" and the records
 * it wrote are then moved back to that time. That rewrite goes straight to
 * the collections and is the only place the seeder bypasses the models.
 */

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

type Scenario =
  | "draft"
  | "new"
  | "overdue"
  | "second_stage"
  | "info_requested"
  | "info_then_approved"
  | "approved"
  | "rejected"
  | "document_rejected";

/** How the 100 demo claims are spread over the lifecycle. */
const SCENARIOS: Array<[Scenario, number]> = [
  ["draft", 8],
  ["new", 14],
  ["overdue", 6],
  ["second_stage", 5],
  ["info_requested", 9],
  ["info_then_approved", 8],
  ["approved", 28],
  ["rejected", 17],
  ["document_rejected", 5],
];

const INFO_REQUESTS = [
  "Please upload a clearer photo of the damage.",
  "Could you confirm the exact time and place of the incident?",
  "Please send the original invoice rather than a quote.",
  "Can you tell us whether anyone else witnessed what happened?",
];
const REJECTION_REASONS = [
  "The damage described is not covered by this product.",
  "The amount claimed is not supported by the documents provided.",
  "The incident happened before the policy started.",
  "This loss was already paid under a previous claim.",
];
const APPROVAL_NOTES = ["Documents check out.", "Amount is in line with similar claims.", undefined, undefined];

interface Person {
  id: string;
  name: string;
  email: string;
  role: Role;
}

interface SeededOrganization {
  seed: OrganizationSeed;
  id: string;
  admin: Person;
  staff: Person[];
  customers: Person[];
  products: Partial<Record<ProductKey, { productId: string; formId: string; workflowId: string }>>;
  /** policy id per customer + product */
  policies: Map<string, string>;
}

export interface SeedOptions {
  /** The moment the demo history ends; defaults to now */
  now?: Date;
  seed?: number;
  log?: (message: string) => void;
}

const staffActor = (person: Person): ClaimActor => ({ userId: person.id, role: person.role, canReadAll: true });
const customerActor = (person: Person): ClaimActor => ({ userId: person.id, role: "customer", canReadAll: false });

/** Drops every collection and stored file the previous seed created. */
export const resetDatabase = async () => {
  const organizations = await runAsSystem(() => Organization.find().select("_id").lean());
  await mongoose.connection.dropDatabase();
  // Recreate indexes (unique emails, claim numbers...) before inserting anything
  await Promise.all(mongoose.modelNames().map((name) => mongoose.model(name).createIndexes()));

  const root = path.resolve(env.UPLOAD_DIR);
  await Promise.all(organizations.map((o) => fs.rm(path.join(root, String(o._id)), { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })));
};

/** Moves everything a step wrote about one claim back to the simulated time. */
const backdate = async (claimId: Types.ObjectId, since: Date, when: Date) => {
  await Promise.all([
    AuditLog.collection.updateMany({ entityId: claimId, at: { $gte: since } }, { $set: { at: when } }),
    Notification.collection.updateMany({ claimId, createdAt: { $gte: since } }, { $set: { createdAt: when, updatedAt: when } }),
    ClaimDocument.collection.updateMany({ claimId, createdAt: { $gte: since } }, { $set: { createdAt: when, updatedAt: when } }),
    ClaimDocument.collection.updateMany({ claimId, verifiedAt: { $gte: since } }, { $set: { verifiedAt: when, updatedAt: when } }),
    ClaimDocument.collection.updateMany(
      { claimId, "comments.at": { $gte: since } },
      { $set: { "comments.$[recent].at": when } },
      { arrayFilters: [{ "recent.at": { $gte: since } }] },
    ),
  ]);
};

export const seedDatabase = async (options: SeedOptions = {}) => {
  const now = options.now ?? new Date();
  const log = options.log ?? (() => undefined);
  const random = createRandom(options.seed ?? 20251205);
  const catalogDate = new Date(now.getTime() - 200 * DAY);
  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, env.BCRYPT_ROUNDS);

  /* ---------------------------- people and catalog ---------------------------- */

  await runAsSystem(() =>
    User.create({ name: SUPER_ADMIN.name, email: SUPER_ADMIN.email, passwordHash, role: "super_admin", organizationId: null }),
  );

  const organizations: SeededOrganization[] = [];
  for (const seed of ORGANIZATIONS) {
    organizations.push(await seedOrganization(seed, passwordHash, now));
    log(`Organization ${seed.name}: ${seed.people.length} users, ${seed.products.length} product(s)`);
  }

  // The catalog existed long before the first demo claim
  await Promise.all([
    ...[Organization, User, Form, Workflow, Product, Policy, BusinessRule].map((model) =>
      model.collection.updateMany({}, { $set: { createdAt: catalogDate, updatedAt: catalogDate } }),
    ),
    FormVersion.collection.updateMany({}, { $set: { publishedAt: catalogDate } }),
    WorkflowVersion.collection.updateMany({}, { $set: { publishedAt: catalogDate } }),
    AuditLog.collection.updateMany({}, { $set: { at: catalogDate } }),
  ]);

  /* --------------------------------- claims --------------------------------- */

  const plans = planClaims(organizations, random, now);
  // Later versions are published part-way through the history: older claims stay on version 1
  const pendingVersions = [
    { at: new Date(now.getTime() - 45 * DAY), publish: () => publishMotorFormV2(organizations, now) },
    { at: new Date(now.getTime() - 30 * DAY), publish: () => publishThirdPartyWorkflowV2(organizations, now) },
  ];

  let done = 0;
  for (const plan of plans) {
    while (pendingVersions.length && plan.startedAt >= pendingVersions[0].at) {
      const version = pendingVersions.shift()!;
      await version.publish();
      log("Published a new form/workflow version (existing claims keep theirs)");
    }
    await runInOrganization(plan.organization.id, () => runClaim(plan, random, now));
    done += 1;
    if (done % 20 === 0) log(`Claims: ${done}/${plans.length}`);
  }
  for (const version of pendingVersions) await version.publish();

  // Claims that sat too long in a stage are escalated, exactly as the server's timer would
  const escalated = await escalateOverdueClaims(now);
  log(`Escalated ${escalated} overdue claim(s)`);

  // Older notifications have been read
  await Notification.collection.updateMany({ createdAt: { $lt: new Date(now.getTime() - 3 * DAY) } }, [
    { $set: { readAt: { $add: ["$createdAt", 2 * HOUR] } } },
  ]);

  return runAsSystem(async () => ({
    organizations: await Organization.countDocuments(),
    users: await User.countDocuments(),
    products: await Product.countDocuments(),
    forms: await Form.countDocuments(),
    workflows: await Workflow.countDocuments(),
    policies: await Policy.countDocuments(),
    businessRules: await BusinessRule.countDocuments(),
    claims: await Claim.countDocuments(),
    documents: await ClaimDocument.countDocuments(),
    auditLogs: await AuditLog.countDocuments(),
    notifications: await Notification.countDocuments(),
  }));
};

/* ------------------------------------------------------------------------ *
 * Organizations, people, forms, workflows, products, rules, policies
 * ------------------------------------------------------------------------ */

const INSURED_ITEMS: Record<ProductKey, string[]> = {
  motor: ["Toyota Corolla 2021", "Volkswagen Golf 2019"],
  home: ["14 Elm Avenue", "3 Harbour View"],
  travel: ["Annual multi-trip cover", "Single trip: Lisbon"],
  health: ["Individual plan", "Family plan"],
  thirdParty: ["Ford Transit 2020", "Honda Civic 2018"],
};

const seedOrganization = async (seed: OrganizationSeed, passwordHash: string, now: Date): Promise<SeededOrganization> => {
  const organization = await runAsSystem(() =>
    Organization.create({ name: seed.name, slug: seed.slug, contactEmail: seed.contactEmail }),
  );
  const organizationId = String(organization._id);

  return runInOrganization(organizationId, async () => {
    const users = await User.create(seed.people.map((person) => ({ ...person, passwordHash })));
    const people: Person[] = users.map((user) => ({ id: String(user._id), name: user.name, email: user.email, role: user.role as Role }));
    const admin = people.find((person) => person.role === "org_admin")!;

    const result: SeededOrganization = {
      seed,
      id: organizationId,
      admin,
      staff: people.filter((person) => person.role === "claims_officer" || person.role === "reviewer"),
      customers: people.filter((person) => person.role === "customer"),
      products: {},
      policies: new Map(),
    };

    for (const key of seed.products) {
      const definition = PRODUCTS[key];

      const { form, issues: formIssues } = await formService.createForm(definition.form, admin.id);
      if (formIssues.length) throw new Error(`Form "${definition.form.name}" is invalid: ${JSON.stringify(formIssues)}`);
      const formId = String(form._id);
      await formService.publishForm(formId, { revision: 1, changeNote: "First version" }, admin.id);

      const { workflow, issues: workflowIssues } = await workflowService.createWorkflow(definition.workflow, admin.id);
      if (workflowIssues.length) throw new Error(`Workflow "${definition.workflow.name}" is invalid: ${JSON.stringify(workflowIssues)}`);
      const workflowId = String(workflow._id);
      await workflowService.publishWorkflow(workflowId, { revision: 1, changeNote: "First version" }, admin.id);

      const product = await productService.createProduct(
        createProductSchema.parse({
          ...definition.product,
          formId,
          workflowId,
          fieldMapping: { amount: "claimAmount", incidentDate: definition.incidentDateField },
        }),
        admin.id,
      );
      result.products[key] = { productId: String(product._id), formId, workflowId };

      // Every customer holds a policy for every product; sum insured = the product limit
      for (const [i, customer] of result.customers.entries()) {
        const policy = await policyService.createPolicy(
          createPolicySchema.parse({
            customerId: customer.id,
            productId: String(product._id),
            startDate: addDays(toIsoDate(now), -400),
            endDate: addDays(toIsoDate(now), 330),
            sumInsured: definition.product.coverage.maxClaimAmount,
            insuredItem: INSURED_ITEMS[key][i % INSURED_ITEMS[key].length],
          }),
          admin.id,
        );
        result.policies.set(`${customer.id}:${key}`, String(policy._id));
      }
    }

    for (const { products, ...rule } of seed.rules) {
      const productIds = products.map((key) => result.products[key]!.productId);
      await ruleService.createRule(createRuleSchema.parse({ ...rule, productIds }), admin.id);
    }

    return result;
  });
};

/** Version 2 of the motor form adds a question. Claims started earlier keep version 1. */
const publishMotorFormV2 = async (organizations: SeededOrganization[], now: Date) => {
  const organization = organizations.find((o) => o.products.motor)!;
  const { formId } = organization.products.motor!;
  const at = new Date(now.getTime() - 45 * DAY);
  await runInOrganization(organization.id, async () => {
    await formService.saveDraft(formId, { schema: motorFormV2, revision: 1 }, organization.admin.id);
    await formService.publishForm(formId, { revision: 2, changeNote: "Ask whether the vehicle can still be driven" }, organization.admin.id);
  });
  await FormVersion.collection.updateOne({ formId: new mongoose.Types.ObjectId(formId), version: 2 }, { $set: { publishedAt: at } });
  await Form.collection.updateOne({ _id: new mongoose.Types.ObjectId(formId) }, { $set: { updatedAt: at, "draft.updatedAt": at } });
};

/** Version 2 of the third-party workflow requires verified documents. Claims submitted earlier keep version 1. */
const publishThirdPartyWorkflowV2 = async (organizations: SeededOrganization[], now: Date) => {
  const organization = organizations.find((o) => o.products.thirdParty)!;
  const { workflowId } = organization.products.thirdParty!;
  const at = new Date(now.getTime() - 30 * DAY);
  await runInOrganization(organization.id, async () => {
    await workflowService.saveDraft(workflowId, { definition: thirdPartyWorkflowV2, revision: 1 }, organization.admin.id);
    await workflowService.publishWorkflow(workflowId, { revision: 2, changeNote: "Verify documents before approval" }, organization.admin.id);
  });
  await WorkflowVersion.collection.updateOne({ workflowId: new mongoose.Types.ObjectId(workflowId), version: 2 }, { $set: { publishedAt: at } });
  await Workflow.collection.updateOne({ _id: new mongoose.Types.ObjectId(workflowId) }, { $set: { updatedAt: at, "draft.updatedAt": at } });
};

/* ------------------------------------------------------------------------ *
 * Claim plans
 * ------------------------------------------------------------------------ */

interface ClaimPlan {
  organization: SeededOrganization;
  scenario: Scenario;
  product: ProductKey;
  customer: Person;
  amount: number;
  /** Draft creation for drafts, submission for everything else */
  startedAt: Date;
}

/** When a claim in this scenario was submitted (hours before now). */
const startHours = (scenario: Scenario, random: Random): number => {
  switch (scenario) {
    case "draft":
      return random.int(1, 240);
    case "new":
      return random.int(1, 20);
    case "overdue":
      return random.int(50, 140);
    case "second_stage":
      return random.int(24, 96);
    case "info_requested":
      return random.int(24, 240);
    case "info_then_approved":
      return random.int(10, 120) * 24;
    default:
      return random.int(5, 150) * 24;
  }
};

const planClaims = (organizations: SeededOrganization[], random: Random, now: Date): ClaimPlan[] => {
  const scenarios = random.shuffle(SCENARIOS.flatMap(([scenario, count]) => Array<Scenario>(count).fill(scenario)));
  const plans: ClaimPlan[] = [];

  let offset = 0;
  for (const organization of organizations) {
    for (const scenario of scenarios.slice(offset, offset + organization.seed.claims)) {
      const product = random.pick(organization.seed.products);
      const routeToSenior = scenario === "second_stage" || random.chance(0.2);
      plans.push({
        organization,
        scenario,
        product,
        customer: random.pick(organization.customers),
        amount: sampleAmount(product, random, {
          high: routeToSenior,
          // Some home claims are small enough for the automatic fast track
          small: scenario === "approved" && product === "home" && random.chance(0.3),
        }),
        startedAt: new Date(now.getTime() - startHours(scenario, random) * HOUR - random.int(0, 59) * 60_000),
      });
    }
    offset += organization.seed.claims;
  }
  // Oldest first, so claim numbers and version changes follow the timeline
  return plans.sort((a, b) => a.startedAt.getTime() - b.startedAt.getTime());
};

/* ------------------------------------------------------------------------ *
 * Running one claim through its lifecycle
 * ------------------------------------------------------------------------ */

const fileFor = (document: SampleDocument, claimLabel: string, n: number) =>
  document.kind === "image"
    ? samplePng(n)
    : samplePdf(document.name.replace(/\.pdf$/, "").replace(/-/g, " ").toUpperCase(), [
        `Reference: ${claimLabel}`,
        `Document ${n}`,
        "Sample document generated for the ClaimHub demo.",
      ]);

let fileCounter = 0;

const runClaim = async (plan: ClaimPlan, random: Random, now: Date) => {
  const { organization, customer } = plan;
  const customerAs = customerActor(customer);
  const policyId = organization.policies.get(`${customer.id}:${plan.product}`)!;
  const latest = new Date(now.getTime() - 60_000);

  // Simulated clock for this claim; every step moves it forward
  let clock = plan.scenario === "draft" ? plan.startedAt : new Date(plan.startedAt.getTime() - random.int(1, 6) * HOUR);
  const draftAt = clock;
  const later = (minHours: number, maxHours: number) => {
    const next = clock.getTime() + random.int(minHours, maxHours) * HOUR + random.int(0, 59) * 60_000;
    clock = new Date(Math.min(next, latest.getTime()));
    return clock;
  };

  let since = new Date();
  const draft = await claimService.createDraft(policyId, customerAs);
  const claimId = draft._id as Types.ObjectId;
  const id = String(claimId);

  /** Runs one step "at" the simulated time and dates its records accordingly. */
  const step = async <T>(when: Date, fn: () => Promise<T>) => {
    since = new Date();
    const result = await fn();
    await backdate(claimId, since, when);
    return result;
  };

  const daysBeforeIncident = random.chance(0.1) && (plan.product === "motor" || plan.product === "home") ? random.int(21, 28) : random.int(1, 12);
  const submitAt = plan.scenario === "draft" ? draftAt : plan.startedAt;
  const incidentDate = toIsoDate(new Date(submitAt.getTime() - daysBeforeIncident * DAY));
  const sample = sampleClaim(plan.product, random, incidentDate, plan.amount, draft.formVersion);
  await backdate(claimId, since, draftAt);

  if (plan.scenario === "draft") {
    // Half-finished: the customer filled in the first few answers
    const partial = Object.fromEntries(Object.entries(sample.answers).slice(0, random.int(2, 4)));
    await step(draftAt, () => claimService.updateAnswers(id, partial, customerAs));
    await Claim.collection.updateOne({ _id: claimId }, { $set: { createdAt: draftAt, updatedAt: draftAt } });
    return;
  }

  await step(draftAt, async () => {
    for (const document of sample.documents) {
      await documentService.uploadDocument(
        id,
        { buffer: fileFor(document, id, ++fileCounter), originalName: document.name, documentKey: document.key },
        customerAs,
      );
    }
    await claimService.updateAnswers(id, sample.answers, customerAs);
  });

  clock = submitAt;
  await step(submitAt, () => claimService.submitClaim(id, customerAs, submitAt));

  const load = async () => (await Claim.findById(claimId).lean())!;

  /** Someone who may act on the claim now and has not approved it yet (four-eyes rule). */
  const actorFor = async (preferRole?: Role) => {
    const claim = await load();
    const approvals = new Set([...(claim.workflow?.approvedBy ?? []), ...(claim.workflow?.approvals ?? []).map((a) => a.userId)].map(String));
    const candidates = organization.staff.filter((s) => claim.actionableRoles.includes(s.role) && !approvals.has(s.id));
    const preferred = candidates.filter((s) => s.role === preferRole);
    return random.pick(preferred.length ? preferred : candidates);
  };

  /** Uploads documents added by business rules and verifies everything waiting for review. */
  const reviewDocuments = async (reviewer: Person, when: Date, options: { comment?: boolean } = {}) =>
    step(when, async () => {
      const claim = await load();
      const documents = await ClaimDocument.find({ claimId }).lean();
      for (const extra of claim.extraDocuments) {
        if (!documents.some((d) => d.documentKey === extra.key && d.status !== "rejected")) {
          await documentService.uploadDocument(
            id,
            { buffer: fileFor({ key: extra.key!, kind: "pdf", name: `${extra.key}.pdf` }, id, ++fileCounter), originalName: `${extra.key}.pdf`, documentKey: extra.key! },
            staffActor(reviewer),
          );
        }
      }
      const pending = await ClaimDocument.find({ claimId, status: "pending" }).lean();
      for (const document of pending) {
        await documentService.verifyDocument(String(document._id), { status: "verified" }, staffActor(reviewer));
      }
      if (options.comment && pending.length) {
        await documentService.addComment(String(pending[0]._id), { text: "Checked against the policy schedule.", internal: true }, staffActor(reviewer));
      }
    });

  const approveOnce = async (when: Date) => {
    const actor = await actorFor("claims_officer");
    await reviewDocuments(actor, when);
    await step(when, () => applyClaimAction(id, { type: "approve", note: random.pick(APPROVAL_NOTES) }, staffActor(actor), when));
  };

  const approveUntilDecided = async () => {
    for (let i = 0; i < 6 && (await load()).status === "in_review"; i++) await approveOnce(later(2, 30));
  };

  const reject = async (when: Date) => {
    const actor = await actorFor();
    await step(when, () => applyClaimAction(id, { type: "reject", reason: random.pick(REJECTION_REASONS) }, staffActor(actor), when));
  };

  const requestInfo = async (when: Date) => {
    const actor = await actorFor("claims_officer");
    await step(when, () => applyClaimAction(id, { type: "request_info", message: random.pick(INFO_REQUESTS) }, staffActor(actor), when));
  };

  // Small claims can be decided automatically at submission
  if ((await load()).status !== "in_review") return finish();

  switch (plan.scenario) {
    case "new":
    case "overdue": {
      if (random.chance(0.5)) {
        const assignee = await actorFor("claims_officer");
        await step(later(0, 2), () => assignClaim(id, assignee.id, staffActor(organization.admin)));
      }
      if (plan.scenario === "new" && random.chance(0.3)) await reviewDocuments(await actorFor("claims_officer"), later(1, 3), { comment: true });
      break;
    }

    case "second_stage":
      await approveOnce(later(3, 20));
      break;

    case "info_requested":
      await requestInfo(later(2, 20));
      break;

    case "info_then_approved": {
      await requestInfo(later(4, 24));
      const replyAt = later(12, 72);
      await step(replyAt, async () => {
        if (random.chance(0.5)) {
          await documentService.uploadDocument(
            id,
            { buffer: samplePng(++fileCounter), originalName: "additional-photo.png", documentKey: "other" },
            customerAs,
          );
        }
        await applyClaimAction(id, { type: "provide_info", message: "Here is the information you asked for. Thank you for your patience." }, customerAs, replyAt);
      });
      await approveUntilDecided();
      break;
    }

    case "approved":
      await reviewDocuments(await actorFor("claims_officer"), later(1, 24), { comment: random.chance(0.4) });
      await approveUntilDecided();
      break;

    case "rejected":
      // Home and health claims always have a second stage, so they can be rejected there
      if ((plan.product === "home" || plan.product === "health") && random.chance(0.5)) await approveOnce(later(2, 30));
      if ((await load()).status === "in_review") await reject(later(4, 48));
      break;

    case "document_rejected": {
      const officer = await actorFor("claims_officer");
      const reviewAt = later(4, 30);
      await step(reviewAt, async () => {
        const [first] = await ClaimDocument.find({ claimId }).sort({ createdAt: 1 }).limit(1).lean();
        await documentService.verifyDocument(
          String(first._id),
          { status: "rejected", reason: "The file does not show the damage clearly enough to assess it." },
          staffActor(officer),
        );
        await documentService.addComment(String(first._id), { text: "Please send a clearer copy if you appeal.", internal: false }, staffActor(officer));
      });
      await reject(later(24, 96));
      break;
    }
  }

  return finish();

  async function finish() {
    await Claim.collection.updateOne({ _id: claimId }, { $set: { createdAt: draftAt, updatedAt: clock } });
  }
};
