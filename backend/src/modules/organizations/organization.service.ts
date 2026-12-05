import mongoose, { type QueryFilter } from "mongoose";
import { runInOrganization } from "../../context/requestContext";
import { AppError } from "../../utils/AppError";
import { escapeRegex, pageMeta } from "../../utils/pagination";
import { hashPassword } from "../auth/auth.service";
import { User } from "../users/user.model";
import { Organization, type OrganizationDoc } from "./organization.model";
import type {
  CreateOrganizationInput,
  ListOrganizationsQuery,
  UpdateOrganizationInput,
} from "./organization.validation";

/**
 * Creates the organization and its first admin atomically: if the admin
 * cannot be created (e.g. email already taken) no orphan organization is left behind.
 */
export const createOrganization = async (input: CreateOrganizationInput) => {
  const passwordHash = await hashPassword(input.admin.password);

  return mongoose.connection.transaction(async (session) => {
    const [organization] = await Organization.create(
      [{ name: input.name, slug: input.slug, contactEmail: input.contactEmail }],
      { session },
    );

    const [admin] = await runInOrganization(String(organization._id), () =>
      User.create(
        [{ name: input.admin.name, email: input.admin.email, passwordHash, role: "org_admin" }],
        { session },
      ),
    );

    return { organization, admin };
  });
};

export const listOrganizations = async (query: ListOrganizationsQuery) => {
  const filter: QueryFilter<OrganizationDoc> = {};
  if (query.status) filter.status = query.status;
  if (query.search) {
    const pattern = new RegExp(escapeRegex(query.search), "i");
    filter.$or = [{ name: pattern }, { slug: pattern }];
  }

  const [items, total] = await Promise.all([
    Organization.find(filter)
      .sort(query.sort)
      .skip((query.page - 1) * query.limit)
      .limit(query.limit)
      .lean(),
    Organization.countDocuments(filter),
  ]);

  return { items, meta: pageMeta(query.page, query.limit, total) };
};

export const getOrganization = async (id: string) => {
  const organization = await Organization.findById(id).lean();
  if (!organization) throw AppError.notFound("Organization not found");
  return organization;
};

export const updateOrganization = async (id: string, input: UpdateOrganizationInput) => {
  const organization = await Organization.findByIdAndUpdate(id, input, {
    returnDocument: "after",
    runValidators: true,
  }).lean();
  if (!organization) throw AppError.notFound("Organization not found");
  return organization;
};
