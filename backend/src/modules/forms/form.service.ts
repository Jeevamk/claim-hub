import mongoose, { type ClientSession, type QueryFilter, type Types } from "mongoose";
import { analyzeFormSchema, type FormSchema, type SchemaIssue } from "@claimhub/shared";
import { AppError } from "../../utils/AppError";
import { escapeRegex, pageMeta } from "../../utils/pagination";
import { checkFieldMapping } from "../products/fieldMapping";
import { Product } from "../products/product.model";
import { Form, FormVersion, type FormDoc } from "./form.model";
import type { CreateFormInput, ListFormsQuery, PublishInput, SaveDraftInput, UpdateFormInput } from "./form.validation";

export const STARTER_SCHEMA: FormSchema = {
  sections: [{ key: "details", title: "Claim details", fields: [] }],
};

/**
 * Drafts are work in progress: they may reference missing fields or contain
 * a loop, and the builder shows those issues. But the JSON must at least have
 * the right shape, or the builder could not even load it back.
 */
const parseDraft = (schema: unknown): { schema: FormSchema; issues: SchemaIssue[] } => {
  const analysis = analyzeFormSchema(schema);
  if (!analysis.schema) {
    throw new AppError(400, "INVALID_FORM_SCHEMA", "The form definition is malformed", analysis.issues);
  }
  return { schema: analysis.schema, issues: analysis.issues };
};

const withIssues = (form: unknown, issues: SchemaIssue[]) => ({ form, issues });

export const createForm = async (input: CreateFormInput, actorId: string) => {
  const { schema, issues } = parseDraft(input.schema ?? STARTER_SCHEMA);
  const form = await Form.create({
    name: input.name,
    description: input.description,
    draft: { schema, revision: 1, updatedBy: actorId, updatedAt: new Date() },
    createdBy: actorId,
  });
  return withIssues(form.toJSON(), issues);
};

export const listForms = async (query: ListFormsQuery) => {
  const filter: QueryFilter<FormDoc> = {};
  if (query.status) filter.status = query.status;
  if (query.search) filter.name = new RegExp(escapeRegex(query.search), "i");

  const [forms, total] = await Promise.all([
    Form.find(filter)
      .select("-draft.schema")
      .sort(query.sort)
      .skip((query.page - 1) * query.limit)
      .limit(query.limit)
      .lean(),
    Form.countDocuments(filter),
  ]);

  const items = forms.map((form) => ({
    ...form,
    hasUnpublishedChanges: form.draft.revision !== form.publishedRevision,
  }));
  return { items, meta: pageMeta(query.page, query.limit, total) };
};

export const getForm = async (id: string) => {
  const form = await Form.findById(id).lean();
  if (!form) throw AppError.notFound("Form not found");
  return withIssues(
    { ...form, hasUnpublishedChanges: form.draft.revision !== form.publishedRevision },
    analyzeFormSchema(form.draft.schema).issues,
  );
};

export const updateForm = async (id: string, input: UpdateFormInput) => {
  const form = await Form.findByIdAndUpdate(id, input, { returnDocument: "after", runValidators: true })
    .select("-draft.schema")
    .lean();
  if (!form) throw AppError.notFound("Form not found");
  return form;
};

/**
 * Saves the draft only if nobody else saved since the caller loaded it.
 * The revision check and the write are one atomic findOneAndUpdate, so two
 * admins editing at once cannot silently overwrite each other's work.
 */
export const saveDraft = async (id: string, input: SaveDraftInput, actorId: string) => {
  const { schema, issues } = parseDraft(input.schema);

  const form = await Form.findOneAndUpdate(
    { _id: id, "draft.revision": input.revision },
    {
      $set: { "draft.schema": schema, "draft.updatedAt": new Date(), "draft.updatedBy": actorId },
      $inc: { "draft.revision": 1 },
    },
    { returnDocument: "after" },
  ).lean();

  if (!form) {
    const current = await Form.findById(id).select("draft.revision").lean();
    if (!current) throw AppError.notFound("Form not found");
    throw new AppError(409, "REVISION_CONFLICT", "This form was changed by someone else. Reload it before saving.", {
      currentRevision: current.draft.revision,
    });
  }

  return withIssues(form, issues);
};

/** A new version must not break products whose amount/date mapping points into this form. */
const assertLinkedProductsStillValid = async (formId: Types.ObjectId, schema: FormSchema, session: ClientSession) => {
  const products = await Product.find({ formId }).select("name fieldMapping").session(session).lean();
  const problems = products.flatMap((product) =>
    checkFieldMapping(schema, product.fieldMapping).map((message) => `${product.name}: ${message}`),
  );
  if (problems.length) {
    throw AppError.unprocessable("This version would break products that use the form", problems);
  }
};

/**
 * Freezes the current draft into the next immutable version.
 * Runs in a transaction: creating the version and moving the form's
 * "latest version" pointer happen together or not at all.
 */
export const publishForm = async (id: string, input: PublishInput, actorId: string) => {
  return mongoose.connection.transaction(async (session) => {
    const form = await Form.findById(id).session(session);
    if (!form) throw AppError.notFound("Form not found");
    if (form.status === "archived") throw AppError.unprocessable("Archived forms cannot be published");

    if (input.revision !== form.draft.revision) {
      throw new AppError(409, "REVISION_CONFLICT", "The draft changed since you reviewed it. Reload before publishing.", {
        currentRevision: form.draft.revision,
      });
    }
    if (form.draft.revision === form.publishedRevision) {
      throw new AppError(409, "NO_CHANGES", `No changes since version ${form.latestVersion}`);
    }

    const analysis = analyzeFormSchema(form.draft.schema);
    if (!analysis.valid) {
      throw new AppError(422, "FORM_INVALID", "Fix the form's problems before publishing", analysis.issues);
    }
    await assertLinkedProductsStillValid(form._id, analysis.schema, session);

    const version = form.latestVersion + 1;
    const [created] = await FormVersion.create(
      [{ formId: form._id, version, schema: analysis.schema, changeNote: input.changeNote, publishedBy: actorId }],
      { session },
    );

    // Compare-and-set on latestVersion: a concurrent publish makes this match nothing
    const result = await Form.updateOne(
      { _id: form._id, latestVersion: form.latestVersion },
      { $set: { latestVersion: version, latestVersionId: created._id, publishedRevision: form.draft.revision } },
      { session },
    );
    if (result.modifiedCount !== 1) {
      throw new AppError(409, "PUBLISH_CONFLICT", "Another version was published at the same time. Reload and try again.");
    }

    return created.toJSON();
  });
};

export const listVersions = async (formId: string) => {
  if (!(await Form.exists({ _id: formId }))) throw AppError.notFound("Form not found");
  return FormVersion.find({ formId }).select("-schema").sort({ version: -1 }).lean();
};

export const getVersion = async (formId: string, version: number) => {
  const formVersion = await FormVersion.findOne({ formId, version }).lean();
  if (!formVersion) throw AppError.notFound("Form version not found");
  return formVersion;
};

/** The latest published version of a form (what new claims are pinned to). */
export const getLatestVersion = async (formId: Types.ObjectId | string) => {
  const form = await Form.findById(formId).select("latestVersionId").lean();
  if (!form?.latestVersionId) return null;
  return FormVersion.findById(form.latestVersionId).lean();
};
