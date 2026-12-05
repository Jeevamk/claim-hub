import bcrypt from "bcryptjs";
import type { Types } from "mongoose";
import { runAsSystem, runInOrganization } from "../src/context/requestContext";
import type { Role } from "../src/modules/auth/permissions";
import { Organization } from "../src/modules/organizations/organization.model";
import { User } from "../src/modules/users/user.model";
import { signAccessToken } from "../src/utils/jwt";

export const PASSWORD = "Password123!";
const passwordHash = bcrypt.hashSync(PASSWORD, 4);

let counter = 0;
const next = () => ++counter;

export const createOrganization = async (overrides: { name?: string; status?: "active" | "suspended" } = {}) => {
  const n = next();
  return Organization.create({ name: overrides.name ?? `Org ${n}`, slug: `org-${n}`, status: overrides.status });
};

export const createUser = async (options: {
  role: Role;
  organizationId?: Types.ObjectId | string | null;
  isActive?: boolean;
  email?: string;
}) => {
  const n = next();
  const data = {
    name: `${options.role} ${n}`,
    email: options.email ?? `${options.role}-${n}@example.test`,
    passwordHash,
    role: options.role,
    isActive: options.isActive ?? true,
  };

  return options.organizationId
    ? runInOrganization(String(options.organizationId), () => User.create(data))
    : runAsSystem(() => User.create({ ...data, organizationId: null }));
};

export const bearer = (user: { _id: Types.ObjectId }) => `Bearer ${signAccessToken(String(user._id))}`;

/** One user per organization role, inside the given organization. */
export const createStaff = async (organizationId: Types.ObjectId) => ({
  org_admin: await createUser({ role: "org_admin", organizationId }),
  claims_officer: await createUser({ role: "claims_officer", organizationId }),
  reviewer: await createUser({ role: "reviewer", organizationId }),
  customer: await createUser({ role: "customer", organizationId }),
});

/** Two fully staffed organizations plus a platform Super Admin. */
export const createTwoOrganizations = async () => {
  const orgA = await createOrganization({ name: "Alpha Insurance" });
  const orgB = await createOrganization({ name: "Beta Assurance" });
  return {
    orgA,
    orgB,
    a: await createStaff(orgA._id),
    b: await createStaff(orgB._id),
    superAdmin: await createUser({ role: "super_admin" }),
  };
};
