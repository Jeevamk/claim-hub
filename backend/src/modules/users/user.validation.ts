import { z } from "zod";
import { objectIdParam, paginationQuery, sortQuery } from "../../utils/pagination";
import { emailSchema, nameSchema, passwordSchema } from "../auth/auth.validation";
import { ORGANIZATION_ROLES } from "../auth/permissions";

// Super Admin can never be granted through an organization's user API
const organizationRole = z.enum(ORGANIZATION_ROLES);

export const userIdParams = z.object({ id: objectIdParam });

export const createUserSchema = z.object({
  name: nameSchema,
  email: emailSchema,
  password: passwordSchema,
  role: organizationRole,
});

export const updateUserSchema = z
  .object({
    name: nameSchema,
    role: organizationRole,
    isActive: z.boolean(),
  })
  .partial()
  .refine((value) => Object.keys(value).length > 0, { message: "Provide at least one field" });

export const listUsersQuery = z.object({
  ...paginationQuery,
  search: z.string().trim().max(100).optional(),
  role: organizationRole.optional(),
  isActive: z
    .enum(["true", "false"])
    .transform((value) => value === "true")
    .optional(),
  sort: sortQuery(["name", "email", "role", "createdAt", "lastLoginAt"], "name"),
});

export type CreateUserInput = z.infer<typeof createUserSchema>;
export type UpdateUserInput = z.infer<typeof updateUserSchema>;
export type ListUsersQuery = z.infer<typeof listUsersQuery>;
