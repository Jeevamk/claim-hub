import type { ReactNode } from "react";
import { Link, Navigate, Outlet, useLocation } from "react-router";
import { Building2, Lock } from "lucide-react";
import type { Permission } from "@claimhub/shared";
import { Button } from "@/components/ui/button";
import { EmptyState, FullPageSpinner } from "@/components/ui/feedback";
import { homePath } from "@/layout/navigation";
import { useAuth } from "./AuthProvider";

/** Signed-in area: sends anonymous visitors to the login page and back afterwards. */
export const RequireAuth = () => {
  const { status } = useAuth();
  const location = useLocation();
  if (status === "loading") return <FullPageSpinner />;
  if (status === "anonymous") return <Navigate to="/login" replace state={{ from: `${location.pathname}${location.search}` }} />;
  return <Outlet />;
};

/** The login page is for signed-out visitors only. */
export const RedirectIfAuthenticated = ({ children }: { children: ReactNode }) => {
  const { status, user, organization } = useAuth();
  const location = useLocation();
  if (status === "loading") return <FullPageSpinner />;
  if (status === "authenticated" && user) {
    const from = (location.state as { from?: string } | null)?.from;
    return <Navigate to={from && from !== "/login" ? from : homePath(user.role, Boolean(organization))} replace />;
  }
  return <>{children}</>;
};

export const HomeRedirect = () => {
  const { user, organization } = useAuth();
  return user ? <Navigate to={homePath(user.role, Boolean(organization))} replace /> : null;
};

/**
 * Hides screens the user has no permission for. This is for a clear UI only:
 * the API authorizes every request itself.
 */
export const RequirePermission = ({
  permissions,
  platform = false,
  children,
}: {
  permissions: Permission[];
  /** Platform-level screen (e.g. organizations): no organization needs to be selected */
  platform?: boolean;
  children?: ReactNode;
}) => {
  const { can, organization, user } = useAuth();
  if (!can(...permissions)) {
    return (
      <EmptyState
        icon={<Lock />}
        title="You don't have access to this page"
        description="Your role does not include this screen. Ask your organization admin if you need it."
        action={
          <Button asChild variant="outline">
            <Link to="/">Go to your home page</Link>
          </Button>
        }
      />
    );
  }
  // A Super Admin has every permission but must pick an organization for tenant data
  if (!platform && user?.role === "super_admin" && !organization) {
    return (
      <EmptyState
        icon={<Building2 />}
        title="Choose an organization"
        description="This screen shows one organization's data. Pick an organization from the switcher at the top to work in it."
      />
    );
  }
  return children ? <>{children}</> : <Outlet />;
};
