import { lazy, type ReactNode } from "react";
import { BrowserRouter, Route, Routes } from "react-router";
import type { Permission } from "@claimhub/shared";
import { HomeRedirect, RedirectIfAuthenticated, RequireAuth, RequirePermission } from "@/auth/guards";
import { AppShell } from "@/layout/AppShell";
import { LoginPage } from "@/pages/LoginPage";
import { NotFoundPage } from "@/pages/NotFoundPage";
import { SettingsPage } from "@/pages/SettingsPage";

// Screens load on first visit, so signing in does not download every page (and the form engine) up front
const ClaimDetailPage = lazy(() => import("@/features/claims/ClaimDetailPage").then((m) => ({ default: m.ClaimDetailPage })));
const ClaimsQueuePage = lazy(() => import("@/features/claims/ClaimsQueuePage").then((m) => ({ default: m.ClaimsQueuePage })));
const NewClaimPage = lazy(() => import("@/features/claims/NewClaimPage").then((m) => ({ default: m.NewClaimPage })));
const ClaimFormPage = lazy(() => import("@/features/claims/ClaimFormPage").then((m) => ({ default: m.ClaimFormPage })));
const FormsListPage = lazy(() => import("@/features/forms/FormsListPage").then((m) => ({ default: m.FormsListPage })));
const FormBuilderPage = lazy(() => import("@/features/forms/builder/FormBuilderPage").then((m) => ({ default: m.FormBuilderPage })));
const ProductsPage = lazy(() => import("@/features/products/ProductsPage").then((m) => ({ default: m.ProductsPage })));
const WorkflowsListPage = lazy(() => import("@/features/workflows/WorkflowsListPage").then((m) => ({ default: m.WorkflowsListPage })));
const WorkflowBuilderPage = lazy(() => import("@/features/workflows/WorkflowBuilderPage").then((m) => ({ default: m.WorkflowBuilderPage })));
const RulesPage = lazy(() => import("@/features/rules/RulesPage").then((m) => ({ default: m.RulesPage })));
const UsersPage = lazy(() => import("@/features/users/UsersPage").then((m) => ({ default: m.UsersPage })));
const DashboardPage = lazy(() => import("@/features/reports/DashboardPage").then((m) => ({ default: m.DashboardPage })));
const ReportsPage = lazy(() => import("@/features/reports/ReportsPage").then((m) => ({ default: m.ReportsPage })));
const AuditLogPage = lazy(() => import("@/features/audit/AuditLogPage").then((m) => ({ default: m.AuditLogPage })));
const OrganizationsPage = lazy(() => import("@/features/organizations/OrganizationsPage").then((m) => ({ default: m.OrganizationsPage })));
const PoliciesPage = lazy(() => import("@/features/policies/PoliciesPage").then((m) => ({ default: m.PoliciesPage })));
const MyClaimsPage = lazy(() => import("@/features/claims/MyClaimsPage").then((m) => ({ default: m.MyClaimsPage })));
const MyPoliciesPage = lazy(() => import("@/features/policies/MyPoliciesPage").then((m) => ({ default: m.MyPoliciesPage })));

/** Each screen with the permissions it needs (the same ones the API enforces). */
const SCREENS: Array<{ path: string; title: string; permissions: Permission[]; platform?: boolean; element: ReactNode }> = [
  { path: "/organizations", title: "Organizations", permissions: ["organization:manage"], platform: true, element: <OrganizationsPage /> },
  { path: "/dashboard", title: "Dashboard", permissions: ["dashboard:view"], element: <DashboardPage /> },
  { path: "/claims", title: "Claims", permissions: ["claim:read_all"], element: <ClaimsQueuePage /> },
  { path: "/claims/assigned", title: "Assigned to me", permissions: ["claim:read_all"], element: <ClaimsQueuePage assignedOnly /> },
  { path: "/claims/new", title: "New claim", permissions: ["claim:create"], element: <NewClaimPage /> },
  { path: "/claims/:id/edit", title: "Edit claim", permissions: ["claim:create"], element: <ClaimFormPage /> },
  { path: "/my-claims", title: "My claims", permissions: ["claim:read_own"], element: <MyClaimsPage /> },
  { path: "/my-policies", title: "My policies", permissions: ["policy:read_own"], element: <MyPoliciesPage /> },
  { path: "/policies", title: "Policies", permissions: ["policy:read"], element: <PoliciesPage /> },
  { path: "/products", title: "Products", permissions: ["product:manage"], element: <ProductsPage /> },
  { path: "/forms", title: "Forms", permissions: ["form:manage"], element: <FormsListPage /> },
  { path: "/forms/:id", title: "Form builder", permissions: ["form:manage"], element: <FormBuilderPage /> },
  { path: "/workflows", title: "Workflows", permissions: ["workflow:manage"], element: <WorkflowsListPage /> },
  { path: "/workflows/:id", title: "Workflow builder", permissions: ["workflow:manage"], element: <WorkflowBuilderPage /> },
  { path: "/rules", title: "Business rules", permissions: ["rule:manage"], element: <RulesPage /> },
  { path: "/users", title: "Users", permissions: ["user:manage"], element: <UsersPage /> },
  { path: "/reports", title: "Reports", permissions: ["report:view"], element: <ReportsPage /> },
  { path: "/audit", title: "Audit log", permissions: ["audit:read"], element: <AuditLogPage /> },
];

export const AppRoutes = () => (
  <Routes>
    <Route
      path="/login"
      element={
        <RedirectIfAuthenticated>
          <LoginPage />
        </RedirectIfAuthenticated>
      }
    />
    <Route element={<RequireAuth />}>
      <Route element={<AppShell />}>
        <Route index element={<HomeRedirect />} />
        {SCREENS.map((screen) => (
          <Route key={screen.path} element={<RequirePermission permissions={screen.permissions} platform={screen.platform} />}>
            <Route path={screen.path} element={screen.element} />
          </Route>
        ))}
        {/* Staff and customers share the claim page; the API returns 404 for claims they cannot see */}
        <Route path="/claims/:id" element={<ClaimDetailPage />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Route>
  </Routes>
);

export const App = () => (
  <BrowserRouter>
    <AppRoutes />
  </BrowserRouter>
);
