/**
 * Role and permission names, shared so the frontend uses exactly the names the
 * API checks. Which role holds which permission is decided on the server only
 * (backend/src/modules/auth/permissions.ts); the frontend reads the current
 * user's permissions from GET /api/auth/me.
 */

export const ROLES = ["super_admin", "org_admin", "claims_officer", "reviewer", "customer"] as const;
export type Role = (typeof ROLES)[number];
export type OrganizationRole = Exclude<Role, "super_admin">;

/** Roles an organization admin may hand out. Super Admin is platform-level only. */
export const ORGANIZATION_ROLES = ROLES.filter((role) => role !== "super_admin") as OrganizationRole[];

/**
 * Routes check permissions (actions), never role names. Changing what a role
 * can do means editing ROLE_PERMISSIONS on the server, not hunting through routes.
 */
export const PERMISSIONS = [
  "organization:manage", // create, suspend and list organizations (platform level)
  "organization:read", // view own organization
  "user:manage",
  "user:read",
  "product:manage",
  "product:read",
  "policy:manage", // issue, change and cancel customer policies
  "policy:read", // every policy in the organization
  "policy:read_own", // only the customer's own policies
  "form:manage",
  "form:publish",
  "form:read",
  "workflow:manage",
  "workflow:publish",
  "workflow:read",
  "rule:manage", // organization-wide business rules
  "claim:create",
  "claim:read_own", // only claims the user filed
  "claim:read_all", // every claim in the organization
  "claim:review", // request information, forward to the next stage
  "claim:decide", // approve / reject at a workflow stage (stage roles are checked too)
  "claim:assign",
  "document:upload",
  "document:verify",
  "dashboard:view",
  "report:view",
  "audit:read",
] as const;
export type Permission = (typeof PERMISSIONS)[number];

/** Display names for the UI */
export const ROLE_LABELS: Record<Role, string> = {
  super_admin: "Super Admin",
  org_admin: "Organization Admin",
  claims_officer: "Claims Officer",
  reviewer: "Reviewer",
  customer: "Customer",
};
