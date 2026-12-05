import type { QueryFilter } from "mongoose";
import { DEFAULT_ELIGIBILITY_RULES } from "@claimhub/shared";
import { AppError } from "../../utils/AppError";
import { escapeRegex, pageMeta } from "../../utils/pagination";
import { Form } from "../forms/form.model";
import { getLatestVersion } from "../forms/form.service";
import { Workflow } from "../workflows/workflow.model";
import { checkFieldMapping, type FieldMapping } from "./fieldMapping";
import { Product, type ProductDoc } from "./product.model";
import type { CreateProductInput, ListProductsQuery, UpdateProductInput } from "./product.validation";

/**
 * Staff see every product. Customers only see products they can actually
 * claim against: active, with a claim form and an approval workflow.
 */
const visibilityFilter = (canManage: boolean): QueryFilter<ProductDoc> =>
  canManage ? {} : { status: "active", formId: { $ne: null }, workflowId: { $ne: null } };

/** Claims follow a published workflow version, so only published workflows can be linked. */
const assertWorkflowLink = async (workflowId: string) => {
  const workflow = await Workflow.findById(workflowId).select("latestVersion").lean();
  if (!workflow) throw new AppError(422, "WORKFLOW_NOT_FOUND", "The selected workflow does not exist");
  if (workflow.latestVersion === 0) {
    throw new AppError(422, "WORKFLOW_NOT_PUBLISHED", "Publish the workflow before linking it to a product");
  }
};

/** Linking a form requires a published version whose fields match the mapping. */
const assertFormLink = async (formId: string, mapping: FieldMapping | null | undefined) => {
  const form = await Form.findById(formId).select("latestVersion").lean();
  if (!form) throw new AppError(422, "FORM_NOT_FOUND", "The selected form does not exist");
  if (form.latestVersion === 0) {
    throw new AppError(422, "FORM_NOT_PUBLISHED", "Publish the form before linking it to a product");
  }

  const version = await getLatestVersion(formId);
  const problems = checkFieldMapping(version!.schema, mapping);
  if (problems.length) throw new AppError(422, "INVALID_FIELD_MAPPING", "The field mapping does not match the form", problems);
};

export const createProduct = async (input: CreateProductInput, actorId: string) => {
  if (input.formId) await assertFormLink(input.formId, input.fieldMapping);
  if (input.workflowId) await assertWorkflowLink(input.workflowId);

  const product = await Product.create({
    ...input,
    eligibilityRules: input.eligibilityRules ?? DEFAULT_ELIGIBILITY_RULES,
    formId: input.formId ?? null,
    workflowId: input.workflowId ?? null,
    fieldMapping: input.formId ? input.fieldMapping : undefined,
    createdBy: actorId,
    updatedBy: actorId,
  });
  return product.toJSON();
};

export const listProducts = async (query: ListProductsQuery, canManage: boolean) => {
  const filter: QueryFilter<ProductDoc> = { ...visibilityFilter(canManage) };
  if (query.insuranceType) filter.insuranceType = query.insuranceType;
  if (query.status && canManage) filter.status = query.status;
  if (query.search) {
    const pattern = new RegExp(escapeRegex(query.search), "i");
    filter.$or = [{ name: pattern }, { code: pattern }];
  }

  const [items, total] = await Promise.all([
    Product.find(filter)
      .sort(query.sort)
      .skip((query.page - 1) * query.limit)
      .limit(query.limit)
      .lean(),
    Product.countDocuments(filter),
  ]);
  return { items, meta: pageMeta(query.page, query.limit, total) };
};

export const getProduct = async (id: string, canManage: boolean) => {
  const product = await Product.findOne({ _id: id, ...visibilityFilter(canManage) }).lean();
  if (!product) throw AppError.notFound("Product not found");
  return product;
};

export const updateProduct = async (id: string, input: UpdateProductInput, actorId: string) => {
  const product = await Product.findById(id);
  if (!product) throw AppError.notFound("Product not found");

  const { coverage, ...rest } = input;
  const formId = rest.formId !== undefined ? rest.formId : product.formId ? String(product.formId) : null;
  const mapping = rest.fieldMapping !== undefined ? rest.fieldMapping : product.fieldMapping;

  // Re-check the link whenever the form or the mapping changes
  if (formId && (rest.formId !== undefined || rest.fieldMapping !== undefined)) {
    await assertFormLink(formId, mapping);
  }
  if (rest.workflowId) await assertWorkflowLink(rest.workflowId);

  const nextCoverage = { ...product.toObject().coverage, ...coverage };
  if (nextCoverage.deductible >= nextCoverage.maxClaimAmount) {
    throw AppError.unprocessable("Deductible must be lower than the maximum claim amount");
  }

  product.set({ ...rest, updatedBy: actorId });
  if (coverage) product.set("coverage", nextCoverage);
  if (formId === null) product.set("fieldMapping", undefined);
  await product.save();
  return product.toJSON();
};

/**
 * What a customer needs to start a claim: the product's rules and documents
 * plus the latest published form version (the version the claim will pin).
 */
export const getClaimForm = async (id: string, canManage: boolean) => {
  const product = await getProduct(id, canManage);
  const formVersion = product.formId ? await getLatestVersion(product.formId) : null;
  if (!formVersion) throw AppError.notFound("This product is not accepting claims yet");

  return {
    product: {
      _id: product._id,
      name: product.name,
      code: product.code,
      insuranceType: product.insuranceType,
      coverage: product.coverage,
      requiredDocuments: product.requiredDocuments,
      fieldMapping: product.fieldMapping,
    },
    formVersion: {
      _id: formVersion._id,
      formId: formVersion.formId,
      version: formVersion.version,
      schema: formVersion.schema,
    },
  };
};
