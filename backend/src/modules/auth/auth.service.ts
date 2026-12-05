import bcrypt from "bcryptjs";
import { env } from "../../config/env";
import { runAsSystem, runInOrganization } from "../../context/requestContext";
import { AppError } from "../../utils/AppError";
import { signAccessToken } from "../../utils/jwt";
import { Organization } from "../organizations/organization.model";
import { User } from "../users/user.model";
import { permissionsFor, type Role } from "./permissions";
import type { LoginInput, RegisterInput } from "./auth.validation";

export const hashPassword = (password: string) => bcrypt.hash(password, env.BCRYPT_ROUNDS);

// Compared against when the email does not exist, so a login for an unknown
// email takes as long as a wrong password (no account enumeration by timing).
let dummyHash: string | undefined;
const getDummyHash = () => (dummyHash ??= bcrypt.hashSync("not-a-real-password", env.BCRYPT_ROUNDS));

const invalidCredentials = () => new AppError(401, "INVALID_CREDENTIALS", "Invalid email or password");

export const login = async ({ email, password }: LoginInput) => {
  // Login happens before we know the user's organization, so it runs unscoped.
  return runAsSystem(async () => {
    const user = await User.findOne({ email }).select("+passwordHash");
    const passwordMatches = await bcrypt.compare(password, user?.passwordHash ?? getDummyHash());

    if (!user || !passwordMatches) throw invalidCredentials();
    if (!user.isActive) throw new AppError(403, "ACCOUNT_DISABLED", "This account has been disabled");

    if (user.organizationId) {
      const organization = await Organization.findById(user.organizationId).select("status").lean();
      if (organization?.status !== "active") {
        throw new AppError(403, "ORGANIZATION_SUSPENDED", "Your organization is suspended");
      }
    }

    user.lastLoginAt = new Date();
    await user.save();

    return { token: signAccessToken(String(user._id)), user: user.toJSON() };
  });
};

export const registerCustomer = async (input: RegisterInput) => {
  const organization = await Organization.findOne({ slug: input.organizationSlug }).lean();
  if (!organization || organization.status !== "active") {
    throw AppError.notFound("Insurance company not found");
  }

  const passwordHash = await hashPassword(input.password);
  const user = await runInOrganization(String(organization._id), () =>
    User.create({ name: input.name, email: input.email, passwordHash, role: "customer" }),
  );

  return { token: signAccessToken(String(user._id)), user: user.toJSON() };
};

/** Profile for the frontend: who am I, where am I acting, and what may I do. */
export const getProfile = async (auth: {
  userId: string;
  role: Role;
  homeOrganizationId: string | null;
  organizationId: string | null;
}) => {
  const user = await runAsSystem(() => User.findById(auth.userId).lean());
  if (!user) throw AppError.unauthorized();

  const organization = auth.organizationId
    ? await Organization.findById(auth.organizationId).select("name slug status").lean()
    : null;

  return { user, organization, permissions: permissionsFor(auth.role) };
};
