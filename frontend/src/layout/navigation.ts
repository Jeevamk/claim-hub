import {
  BarChart3,
  Building2,
  ClipboardList,
  FilePlus2,
  FileStack,
  FileText,
  GitBranch,
  Inbox,
  LayoutDashboard,
  ListChecks,
  Package,
  ScrollText,
  Settings,
  ShieldCheck,
  UserCheck,
  Users,
  type LucideIcon,
} from "lucide-react";
import type { Permission, Role } from "@claimhub/shared";

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  /** Shown only when the user has every one of these permissions */
  permissions?: Permission[];
  /** Further limited to these roles (when wording or purpose differs per role) */
  roles?: Role[];
  /** Organization-scoped: hidden for a Super Admin until they pick an organization */
  needsOrganization?: boolean;
}

export interface NavSection {
  title?: string;
  items: NavItem[];
}

/** Queue wording follows the person's job, as in the design. */
const queueLabel = (role: Role) =>
  role === "claims_officer" ? "Intake queue" : role === "reviewer" ? "Review queue" : "Claims";

export const buildNavigation = (role: Role): NavSection[] => [
  {
    items: [
      { to: "/organizations", label: "Organizations", icon: Building2, permissions: ["organization:manage"] },
      { to: "/dashboard", label: "Dashboard", icon: LayoutDashboard, permissions: ["dashboard:view"], needsOrganization: true },
      // Customers
      { to: "/my-claims", label: "My claims", icon: ClipboardList, permissions: ["claim:read_own"], roles: ["customer"] },
      { to: "/claims/new", label: "New claim", icon: FilePlus2, permissions: ["claim:create"], roles: ["customer"] },
      { to: "/my-policies", label: "My policies", icon: ShieldCheck, permissions: ["policy:read_own"], roles: ["customer"] },
    ],
  },
  {
    title: "Claims",
    items: [
      { to: "/claims", label: queueLabel(role), icon: Inbox, permissions: ["claim:read_all"], needsOrganization: true },
      {
        to: "/claims/assigned",
        label: role === "reviewer" ? "My reviews" : "Assigned to me",
        icon: UserCheck,
        permissions: ["claim:read_all"],
        roles: ["claims_officer", "reviewer"],
      },
      { to: "/policies", label: "Policies", icon: FileText, permissions: ["policy:read"], roles: ["org_admin", "claims_officer", "super_admin"], needsOrganization: true },
    ],
  },
  {
    title: "Configuration",
    items: [
      { to: "/products", label: "Products", icon: Package, permissions: ["product:manage"], needsOrganization: true },
      { to: "/forms", label: "Forms", icon: FileStack, permissions: ["form:manage"], needsOrganization: true },
      { to: "/workflows", label: "Workflows", icon: GitBranch, permissions: ["workflow:manage"], needsOrganization: true },
      { to: "/rules", label: "Business rules", icon: ListChecks, permissions: ["rule:manage"], needsOrganization: true },
    ],
  },
  {
    title: "Administration",
    items: [
      { to: "/users", label: "Users", icon: Users, permissions: ["user:manage"], needsOrganization: true },
      { to: "/reports", label: "Reports", icon: BarChart3, permissions: ["report:view"], needsOrganization: true },
      { to: "/audit", label: "Audit log", icon: ScrollText, permissions: ["audit:read"], needsOrganization: true },
      { to: "/settings", label: "Settings", icon: Settings },
    ],
  },
];

/** The sections and items this user can see right now. */
export const visibleNavigation = (role: Role, permissions: readonly Permission[], hasOrganization: boolean): NavSection[] =>
  buildNavigation(role)
    .map((section) => ({
      ...section,
      items: section.items.filter(
        (item) =>
          (item.permissions ?? []).every((p) => permissions.includes(p)) &&
          (!item.roles || item.roles.includes(role)) &&
          (!item.needsOrganization || hasOrganization),
      ),
    }))
    .filter((section) => section.items.length > 0);

/** Where each role starts after signing in. */
export const homePath = (role: Role, hasOrganization: boolean) => {
  switch (role) {
    case "super_admin":
      return hasOrganization ? "/dashboard" : "/organizations";
    case "customer":
      return "/my-claims";
    case "org_admin":
      return "/dashboard";
    default:
      return "/claims";
  }
};
