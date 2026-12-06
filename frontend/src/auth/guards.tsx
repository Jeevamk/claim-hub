import { useEffect, type ReactNode } from "react";
import { Navigate, Outlet, useLocation } from "react-router";
import { toast } from "sonner";
import { Building2 } from "lucide-react";
import type { Permission } from "@claimhub/shared";
import { EmptyState, FullPageSpinner } from "@/components/ui/feedback";
import { homePath } from "@/layout/navigation";
import { canVisit } from "./access";
import { useAuth } from "./AuthProvider";

/** Signed-in area: sends anonymous visitors to the login page and back afterwards. */
export const RequireAuth = () => {
  const { status } = useAuth();
  const location = useLocation();
  if (status === "loading") return <FullPageSpinner />;
  if (status === "anonymous") return <Navigate to="/login" replace state={{ from: `${location.pathname}${location.search}` }} />;
  return <Outlet />;
};

/**
 * The login page is for signed-out visitors only. After signing in, people go
 * back to the page they were sent away from, but only if THEY may open it: the
 * remembered page may belong to whoever was signed in before.
 */
export const RedirectIfAuthenticated = ({ children }: { children: ReactNode }) => {
  const { status, user, organization, permissions } = useAuth();
  const location = useLocation();
  if (status === "loading") return <FullPageSpinner />;
  if (status === "authenticated" && user) {
    const from = (location.state as { from?: string } | null)?.from;
    const viewer = { role: user.role, permissions, hasOrganization: Boolean(organization) };
    const allowed = from && from !== "/login" && canVisit(from.split("?")[0], viewer);
    return <Navigate to={allowed ? from : homePath(user.role, Boolean(organization))} replace />;
  }
  return <>{children}</>;
};

/** Sends someone to their own home page, saying why (once, even in StrictMode). */
const RedirectHome = () => {
  const { user, organization } = useAuth();
  useEffect(() => {
    toast.info("That page is not part of your role, so we took you to your home page.", { id: "outside-role" });
  }, []);
  return user ? <Navigate to={homePath(user.role, Boolean(organization))} replace /> : null;
};

export const HomeRedirect = () => {
  const { user, organization } = useAuth();
  return user ? <Navigate to={homePath(user.role, Boolean(organization))} replace /> : null;
};

/**
 * Screens outside the user's role redirect to their home page (an old link or
 * bookmark should not end in a dead end). This is for a clear UI only: the
 * API authorizes every request itself.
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
  if (!can(...permissions)) return <RedirectHome />;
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
