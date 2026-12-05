import { z } from "zod";
import { objectIdParam, paginationQuery, sortQuery } from "../../utils/pagination";
import { emailSchema, nameSchema, passwordSchema } from "../auth/auth.validation";
import { ORGANIZATION_STATUSES } from "./organization.model";

export const organizationIdParams = z.object({ id: objectIdParam });

export const createOrganizationSchema = z.object({
  name: nameSchema,
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Use lowercase letters, numbers and single hyphens")
    .max(60),
  contactEmail: emailSchema.optional(),
  // Every organization starts with an admin, created in the same transaction
  admin: z.object({
    name: nameSchema,
    email: emailSchema,
    password: passwordSchema,
  }),
});

export const updateOrganizationSchema = z
  .object({
    name: nameSchema,
    contactEmail: emailSchema,
    status: z.enum(ORGANIZATION_STATUSES),
  })
  .partial()
  .refine((value) => Object.keys(value).length > 0, { message: "Provide at least one field" });

export const listOrganizationsQuery = z.object({
  ...paginationQuery,
  search: z.string().trim().max(100).optional(),
  status: z.enum(ORGANIZATION_STATUSES).optional(),
  sort: sortQuery(["name", "createdAt"], "name"),
});

export type CreateOrganizationInput = z.infer<typeof createOrganizationSchema>;
export type UpdateOrganizationInput = z.infer<typeof updateOrganizationSchema>;
export type ListOrganizationsQuery = z.infer<typeof listOrganizationsQuery>;
