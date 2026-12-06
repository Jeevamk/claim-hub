import { matchPath } from "react-router";
import type { Permission, Role } from "@claimhub/shared";

/**
 * Which screen needs which permissions (the same ones the API enforces).
 * Used to build the routes and to decide where to send someone after they
 * sign in, so nobody is ever sent to a screen their role cannot open.
 */
export const SCREEN_ACCESS = [
  { path: "/organizations", permissions: ["organization:manage"], platform: true },
  { path: "/dashboard", permissions: ["dashboard:view"] },
  { path: "/claims", permissions: ["claim:read_all"] },
  { path: "/claims/assigned", permissions: ["claim:read_all"] },
  { path: "/claims/new", permissions: ["claim:create"] },
  { path: "/claims/:id/edit", permissions: ["claim:create"] },
  { path: "/my-claims", permissions: ["claim:read_own"] },
  { path: "/my-policies", permissions: ["policy:read_own"] },
  { path: "/policies", permissions: ["policy:read"] },
  { path: "/products", permissions: ["product:manage"] },
  { path: "/forms", permissions: ["form:manage"] },
  { path: "/forms/:id", permissions: ["form:manage"] },
  { path: "/workflows", permissions: ["workflow:manage"] },
  { path: "/workflows/:id", permissions: ["workflow:manage"] },
  { path: "/rules", permissions: ["rule:manage"] },
  { path: "/users", permissions: ["user:manage"] },
  { path: "/reports", permissions: ["report:view"] },
  { path: "/audit", permissions: ["audit:read"] },
] as const satisfies ReadonlyArray<{ path: string; permissions: readonly Permission[]; platform?: boolean }>;

export type ScreenPath = (typeof SCREEN_ACCESS)[number]["path"];

export interface Viewer {
  role: Role;
  permissions: readonly Permission[];
  hasOrganization: boolean;
}

/**
 * Whether this person can open the page at `pathname`. Pages without an entry
 * (a claim, settings) are open to every signed-in user; the API still decides
 * what they may see there.
 */
export const canVisit = (pathname: string, viewer: Viewer) => {
  const screen = SCREEN_ACCESS.find((s) => matchPath({ path: s.path, end: true }, pathname));
  if (!screen) return true;
  if (!screen.permissions.every((p) => viewer.permissions.includes(p))) return false;
  // A Super Admin works on organization data only after choosing an organization
  const platform = "platform" in screen && screen.platform;
  return platform || viewer.role !== "super_admin" || viewer.hasOrganization;
};
