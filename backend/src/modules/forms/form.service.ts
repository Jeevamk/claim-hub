import type { QueryFilter } from "mongoose";
import { analyzeFormSchema, type FormSchema } from "@claimhub/shared";
import { AppError } from "../../utils/AppError";
import { escapeRegex, pageMeta } from "../../utils/pagination";
import { createVersionedResource } from "../../utils/versioning";
import { checkFieldMapping } from "../products/fieldMapping";
import { Product } from "../products/product.model";
import { Form, FormVersion, type FormDoc, type FormVersionDoc } from "./form.model";
import type { CreateFormInput, ListFormsQuery, PublishInput, SaveDraftInput, UpdateFormInput } from "./form.validation";

export const STARTER_SCHEMA: FormSchema = {
  sections: [{ key: "details", title: "Claim details", fields: [] }],
};

/** Drafts, versions and publishing follow the same rules as workflows (see utils/versioning). */
const versioning = createVersionedResource<FormSchema, FormVersionDoc>({
  label: "Form",
  container: Form,
  versions: FormVersion,
  ownerField: "formId",
  contentField: "schema",
  analyze: (input) => {
    const analysis = analyzeFormSchema(input);
    return { valid: analysis.valid, content: analysis.schema, issues: analysis.issues };
  },
  // A new version must not break products whose amount/date mapping points into this form
  beforePublish: async (formId, schema, session) => {
    const products = await Product.find({ formId }).select("name fieldMapping").session(session).lean();
    const problems = products.flatMap((product) =>
      checkFieldMapping(schema, product.fieldMapping).map((message) => `${product.name}: ${message}`),
    );
    if (problems.length) throw AppError.unprocessable("This version would break products that use the form", problems);
  },
});

const unpublishedChanges = <T extends { draft: { revision: number }; publishedRevision: number }>(form: T) => ({
  ...form,
  hasUnpublishedChanges: form.draft.revision !== form.publishedRevision,
});

export const createForm = async (input: CreateFormInput, actorId: string) => {
  const { content, issues } = versioning.parseDraft(input.schema ?? STARTER_SCHEMA);
  const form = await Form.create({
    name: input.name,
    description: input.description,
    draft: { schema: content, revision: 1, updatedBy: actorId, updatedAt: new Date() },
    createdBy: actorId,
  });
  return { form: form.toJSON(), issues };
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
  return { items: forms.map(unpublishedChanges), meta: pageMeta(query.page, query.limit, total) };
};

export const getForm = async (id: string) => {
  const form = await Form.findById(id).lean();
  if (!form) throw AppError.notFound("Form not found");
  return { form: unpublishedChanges(form), issues: analyzeFormSchema(form.draft.schema).issues };
};

export const updateForm = async (id: string, input: UpdateFormInput) => {
  const form = await Form.findByIdAndUpdate(id, input, { returnDocument: "after", runValidators: true })
    .select("-draft.schema")
    .lean();
  if (!form) throw AppError.notFound("Form not found");
  return form;
};

export const saveDraft = (id: string, input: SaveDraftInput, actorId: string) =>
  versioning.saveDraft(id, input.schema, input.revision, actorId);

export const publishForm = (id: string, input: PublishInput, actorId: string) => versioning.publish(id, input, actorId);

export const listVersions = (formId: string) => versioning.listVersions(formId);

export const getVersion = (formId: string, version: number) => versioning.getVersion(formId, version);

/** The latest published version of a form (what new claims are pinned to). */
export const getLatestVersion = (formId: Parameters<typeof versioning.getLatestVersion>[0]) =>
  versioning.getLatestVersion(formId);
