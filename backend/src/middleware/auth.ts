import type { RequestHandler } from "express";
import { isValidObjectId } from "mongoose";
import { runAsSystem, runWithContext } from "../context/requestContext";
import { hasPermissions, type Permission } from "../modules/auth/permissions";
import { Organization } from "../modules/organizations/organization.model";
import { User } from "../modules/users/user.model";
import { AppError } from "../utils/AppError";
import { verifyAccessToken } from "../utils/jwt";

export const ORGANIZATION_HEADER = "x-organization-id";

/**
 * Verifies the bearer token, loads the user fresh from the database and opens
 * the request context that the tenant plugin reads. Every later query in this
 * request is automatically scoped to req.auth.organizationId.
 */
export const authenticate: RequestHandler = async (req, _res, next) => {
  const header = req.headers.authorization;
  if (!header?.startsWith("Bearer ")) throw AppError.unauthorized();

  const { sub, iat } = verifyAccessToken(header.slice("Bearer ".length));

  const user = await runAsSystem(() =>
    User.findById(sub).select("role organizationId isActive passwordChangedAt").lean(),
  );
  if (!user || !user.isActive) {
    throw new AppError(401, "ACCOUNT_INACTIVE", "Account is inactive or no longer exists");
  }
  // A password reset signs out every session that existed before it (JWT times are whole seconds)
  if (user.passwordChangedAt && iat < Math.floor(user.passwordChangedAt.getTime() / 1000)) {
    throw new AppError(401, "SESSION_EXPIRED", "Your password was changed. Please sign in again.");
  }

  const homeOrganizationId = user.organizationId ? String(user.organizationId) : null;
  let organizationId = homeOrganizationId;

  if (homeOrganizationId) {
    const organization = await Organization.findById(homeOrganizationId).select("status").lean();
    if (!organization || organization.status !== "active") {
      throw new AppError(403, "ORGANIZATION_SUSPENDED", "Your organization is suspended");
    }
  } else if (user.role === "super_admin") {
    // A Super Admin works inside an organization only when they explicitly choose one.
    const requested = req.header(ORGANIZATION_HEADER);
    if (requested) {
      if (!isValidObjectId(requested) || !(await Organization.exists({ _id: requested }))) {
        throw AppError.notFound("Organization not found");
      }
      organizationId = requested;
    }
  }

  req.auth = { userId: String(user._id), role: user.role, homeOrganizationId, organizationId };

  runWithContext(
    { userId: req.auth.userId, role: user.role, organizationId, isSystem: false },
    () => next(),
  );
};

/** Requires every listed permission. Use after authenticate. */
export const authorize =
  (...required: Permission[]): RequestHandler =>
  (req, _res, next) => {
    if (!req.auth) throw AppError.unauthorized();
    if (!hasPermissions(req.auth.role, required)) throw AppError.forbidden();
    next();
  };

/** For organization-owned resources. Only a Super Admin can reach this without one. */
export const requireOrganization: RequestHandler = (req, _res, next) => {
  if (!req.auth?.organizationId) {
    throw new AppError(
      400,
      "ORGANIZATION_REQUIRED",
      "Select an organization with the X-Organization-Id header",
    );
  }
  next();
};
