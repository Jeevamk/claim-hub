import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { Permission, Role } from "@claimhub/shared";
import { api, UNAUTHORIZED_EVENT } from "@/lib/api";
import { session } from "@/lib/session";

export interface CurrentUser {
  _id: string;
  name: string;
  email: string;
  role: Role;
  organizationId: string | null;
}

export interface CurrentOrganization {
  _id: string;
  name: string;
  slug: string;
  status: "active" | "suspended";
}

interface Profile {
  user: CurrentUser;
  /** The organization in scope: the user's own, or the one a Super Admin chose */
  organization: CurrentOrganization | null;
  permissions: Permission[];
}

type Status = "anonymous" | "loading" | "authenticated";

interface AuthContextValue {
  status: Status;
  user: CurrentUser | null;
  organization: CurrentOrganization | null;
  permissions: Permission[];
  can: (...permissions: Permission[]) => boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => void;
  /** Super Admin: start or stop working inside an organization */
  switchOrganization: (organizationId: string | null) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

/**
 * Who is signed in and what they may do. The permission list comes from the
 * server (GET /auth/me) and only decides what the UI shows; every request is
 * still authorized by the API.
 */
export const AuthProvider = ({ children }: { children: ReactNode }) => {
  const queryClient = useQueryClient();
  const [token, setToken] = useState(session.getToken);
  const [organizationId, setOrganizationId] = useState(session.getOrganizationId);

  const profile = useQuery({
    queryKey: ["me", token, organizationId],
    queryFn: ({ signal }) => api.get<Profile>("/auth/me", undefined, signal),
    enabled: Boolean(token),
    staleTime: 5 * 60_000,
    retry: false,
  });

  const logout = useCallback(() => {
    session.clear();
    setToken(null);
    setOrganizationId(null);
    queryClient.clear();
  }, [queryClient]);

  // An expired or revoked token signs the user out wherever the request came from
  useEffect(() => {
    window.addEventListener(UNAUTHORIZED_EVENT, logout);
    return () => window.removeEventListener(UNAUTHORIZED_EVENT, logout);
  }, [logout]);

  // A Super Admin's saved organization may have been deleted; fall back to platform view
  useEffect(() => {
    if (organizationId && profile.isError) {
      session.setOrganizationId(null);
      setOrganizationId(null);
    }
  }, [organizationId, profile.isError]);

  const login = useCallback(
    async (email: string, password: string) => {
      const result = await api.post<{ token: string; user: CurrentUser }>("/auth/login", { email, password });
      queryClient.clear();
      session.clear();
      session.setToken(result.token);
      setOrganizationId(null);
      setToken(result.token);
    },
    [queryClient],
  );

  const switchOrganization = useCallback(
    (id: string | null) => {
      session.setOrganizationId(id);
      setOrganizationId(id);
      // Everything cached belongs to the previous organization
      queryClient.removeQueries({ predicate: (query) => query.queryKey[0] !== "me" });
    },
    [queryClient],
  );

  const value = useMemo<AuthContextValue>(() => {
    const data = profile.data;
    const permissions = data?.permissions ?? [];
    return {
      // An error with a saved organization is resolved by the effect above, so keep waiting
      status: !token ? "anonymous" : data ? "authenticated" : profile.isError && !organizationId ? "anonymous" : "loading",
      user: data?.user ?? null,
      organization: data?.organization ?? null,
      permissions,
      can: (...required) => required.every((p) => permissions.includes(p)),
      login,
      logout,
      switchOrganization,
    };
  }, [profile.data, profile.isError, token, organizationId, login, logout, switchOrganization]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used inside AuthProvider");
  return context;
};
