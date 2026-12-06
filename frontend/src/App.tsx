import { lazy, type ReactNode } from "react";
import { BrowserRouter, Route, Routes } from "react-router";
import { SCREEN_ACCESS, type ScreenPath } from "@/auth/access";
import { HomeRedirect, RedirectIfAuthenticated, RequireAuth, RequirePermission } from "@/auth/guards";
import { AppShell } from "@/layout/AppShell";
import { ForgotPasswordPage } from "@/pages/ForgotPasswordPage";
import { LoginPage } from "@/pages/LoginPage";
import { NotFoundPage } from "@/pages/NotFoundPage";
import { ResetPasswordPage } from "@/pages/ResetPasswordPage";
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

/** The page shown for each screen; the permissions each needs live in auth/access.ts. */
const SCREENS: Record<ScreenPath, ReactNode> = {
  "/organizations": <OrganizationsPage />,
  "/dashboard": <DashboardPage />,
  "/claims": <ClaimsQueuePage />,
  "/claims/assigned": <ClaimsQueuePage assignedOnly />,
  "/claims/new": <NewClaimPage />,
  "/claims/:id/edit": <ClaimFormPage />,
  "/my-claims": <MyClaimsPage />,
  "/my-policies": <MyPoliciesPage />,
  "/policies": <PoliciesPage />,
  "/products": <ProductsPage />,
  "/forms": <FormsListPage />,
  "/forms/:id": <FormBuilderPage />,
  "/workflows": <WorkflowsListPage />,
  "/workflows/:id": <WorkflowBuilderPage />,
  "/rules": <RulesPage />,
  "/users": <UsersPage />,
  "/reports": <ReportsPage />,
  "/audit": <AuditLogPage />,
};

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
    <Route
      path="/forgot-password"
      element={
        <RedirectIfAuthenticated>
          <ForgotPasswordPage />
        </RedirectIfAuthenticated>
      }
    />
    {/* Open even when signed in: the link comes from an email */}
    <Route path="/reset-password" element={<ResetPasswordPage />} />
    <Route element={<RequireAuth />}>
      <Route element={<AppShell />}>
        <Route index element={<HomeRedirect />} />
        {SCREEN_ACCESS.map((screen) => (
          <Route key={screen.path} element={<RequirePermission permissions={[...screen.permissions]} platform={"platform" in screen && screen.platform} />}>
            <Route path={screen.path} element={SCREENS[screen.path]} />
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
