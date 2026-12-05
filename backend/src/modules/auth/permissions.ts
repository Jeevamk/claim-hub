export const ROLES = ["super_admin", "org_admin", "claims_officer", "reviewer", "customer"] as const;
export type Role = (typeof ROLES)[number];

/** Roles an organization admin may hand out. Super Admin is platform-level only. */
export const ORGANIZATION_ROLES = ROLES.filter((role) => role !== "super_admin") as Exclude<Role, "super_admin">[];

/**
 * Routes check permissions (actions), never role names. Changing what a role
 * can do means editing ROLE_PERMISSIONS below, not hunting through routes.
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

const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  super_admin: PERMISSIONS,

  // Configures the organization. Deliberately cannot review or decide claims:
  // the person who designs the approval rules should not also approve claims.
  org_admin: [
    "organization:read",
    "user:manage",
    "user:read",
    "product:manage",
    "product:read",
    "policy:manage",
    "policy:read",
    "form:manage",
    "form:publish",
    "form:read",
    "workflow:manage",
    "workflow:publish",
    "workflow:read",
    "rule:manage",
    "claim:read_all",
    "claim:assign",
    "dashboard:view",
    "report:view",
    "audit:read",
  ],

  claims_officer: [
    "organization:read",
    "product:read",
    "policy:read",
    "form:read",
    "workflow:read",
    "claim:read_all",
    "claim:review",
    "claim:decide",
    "claim:assign",
    "document:upload",
    "document:verify",
    "dashboard:view",
    "report:view",
  ],

  reviewer: [
    "organization:read",
    "product:read",
    "policy:read",
    "form:read",
    "workflow:read",
    "claim:read_all",
    "claim:decide",
    "document:verify",
    "dashboard:view",
  ],

  customer: [
    "organization:read",
    "product:read",
    "policy:read_own",
    "form:read",
    "claim:create",
    "claim:read_own",
    "document:upload",
  ],
};

export const permissionsFor = (role: Role): readonly Permission[] => ROLE_PERMISSIONS[role];

export const hasPermissions = (role: Role, required: readonly Permission[]): boolean => {
  const granted = ROLE_PERMISSIONS[role];
  return required.every((permission) => granted.includes(permission));
};
