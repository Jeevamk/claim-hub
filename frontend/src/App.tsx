import { BrowserRouter, Route, Routes } from "react-router";
import type { Permission } from "@claimhub/shared";
import { HomeRedirect, RedirectIfAuthenticated, RequireAuth, RequirePermission } from "@/auth/guards";
import { AppShell } from "@/layout/AppShell";
import { LoginPage } from "@/pages/LoginPage";
import { ComingSoonPage, NotFoundPage } from "@/pages/PlaceholderPages";
import { SettingsPage } from "@/pages/SettingsPage";

/** Each screen with the permissions it needs (the same ones the API enforces). */
const SCREENS: Array<{ path: string; title: string; permissions: Permission[]; platform?: boolean }> = [
  { path: "/organizations", title: "Organizations", permissions: ["organization:manage"], platform: true },
  { path: "/dashboard", title: "Dashboard", permissions: ["dashboard:view"] },
  { path: "/claims", title: "Claims", permissions: ["claim:read_all"] },
  { path: "/claims/assigned", title: "Assigned to me", permissions: ["claim:read_all"] },
  { path: "/claims/new", title: "New claim", permissions: ["claim:create"] },
  { path: "/my-claims", title: "My claims", permissions: ["claim:read_own"] },
  { path: "/my-policies", title: "My policies", permissions: ["policy:read_own"] },
  { path: "/policies", title: "Policies", permissions: ["policy:read"] },
  { path: "/products", title: "Products", permissions: ["product:manage"] },
  { path: "/forms", title: "Forms", permissions: ["form:manage"] },
  { path: "/workflows", title: "Workflows", permissions: ["workflow:manage"] },
  { path: "/rules", title: "Business rules", permissions: ["rule:manage"] },
  { path: "/users", title: "Users", permissions: ["user:manage"] },
  { path: "/reports", title: "Reports", permissions: ["report:view"] },
  { path: "/audit", title: "Audit log", permissions: ["audit:read"] },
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
            <Route path={screen.path} element={<ComingSoonPage title={screen.title} />} />
          </Route>
        ))}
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
