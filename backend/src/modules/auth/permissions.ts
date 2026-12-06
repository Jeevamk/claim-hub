import { PERMISSIONS, type Permission, type Role } from "@claimhub/shared";

// Names live in @claimhub/shared so the frontend uses the same ones
export { ORGANIZATION_ROLES, PERMISSIONS, ROLES, type Permission, type Role } from "@claimhub/shared";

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
