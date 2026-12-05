import type { Role } from "../modules/auth/permissions";

export interface AuthUser {
  userId: string;
  role: Role;
  /** The user's own organization (null for Super Admin). */
  homeOrganizationId: string | null;
  /** The organization this request acts in. For Super Admin: from X-Organization-Id. */
  organizationId: string | null;
}

declare global {
  namespace Express {
    interface Request {
      auth?: AuthUser;
    }
  }
}
