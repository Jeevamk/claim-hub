import { useNavigate } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { Building2, Check, ChevronDown, LogOut, Menu, Moon, Settings, Sun, User } from "lucide-react";
import { ROLE_LABELS } from "@claimhub/shared";
import { useAuth } from "@/auth/AuthProvider";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { api } from "@/lib/api";
import { useTheme } from "@/theme/ThemeProvider";
import { Logo } from "./Logo";
import { NotificationBell } from "./NotificationBell";

export const ThemeToggle = () => {
  const { resolved, toggle } = useTheme();
  const next = resolved === "dark" ? "light" : "dark";
  return (
    <Button variant="ghost" size="icon-sm" onClick={toggle} aria-label={`Switch to ${next} mode`} title={`Switch to ${next} mode`}>
      {resolved === "dark" ? <Sun /> : <Moon />}
    </Button>
  );
};

/** Super Admin: choose which organization to work in (sent as X-Organization-Id). */
const OrganizationSwitcher = () => {
  const { organization, switchOrganization } = useAuth();
  const navigate = useNavigate();
  const organizations = useQuery({
    queryKey: ["organizations", "switcher"],
    queryFn: () => api.page<{ _id: string; name: string; status: string }>("/organizations", { limit: 100, sort: "name" }),
    staleTime: 60_000,
  });

  const choose = (id: string | null) => {
    switchOrganization(id);
    navigate(id ? "/dashboard" : "/organizations");
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm" className="max-w-52">
          <Building2 />
          <span className="truncate">{organization?.name ?? "Platform"}</span>
          <ChevronDown className="opacity-60" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="max-h-80 overflow-y-auto">
        <DropdownMenuLabel>Work in</DropdownMenuLabel>
        <DropdownMenuItem onSelect={() => choose(null)}>
          {organization ? <span className="size-4" /> : <Check />}
          Platform (all organizations)
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        {organizations.data?.data.map((org) => (
          <DropdownMenuItem key={org._id} onSelect={() => choose(org._id)} disabled={org.status !== "active"}>
            {organization?._id === org._id ? <Check /> : <span className="size-4" />}
            <span className="truncate">{org.name}</span>
            {org.status !== "active" && <span className="ml-auto text-xs text-muted-foreground">Suspended</span>}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

const UserMenu = () => {
  const { user, organization, logout } = useAuth();
  const navigate = useNavigate();
  if (!user) return null;
  // Staff see their organization's name in the design; customers see their own name
  const label = user.role === "super_admin" ? ROLE_LABELS.super_admin : user.role === "customer" ? user.name : (organization?.name ?? user.name);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" className="gap-2 px-2">
          <User className="text-muted-foreground" />
          <span className="hidden max-w-40 truncate sm:inline">{label}</span>
          <ChevronDown className="opacity-60" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <div className="px-2 py-2">
          <p className="truncate text-sm font-medium">{user.name}</p>
          <p className="truncate text-xs text-muted-foreground">{user.email}</p>
          <p className="mt-1 text-xs text-muted-foreground">
            {ROLE_LABELS[user.role]}
            {organization && ` · ${organization.name}`}
          </p>
        </div>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => navigate("/settings")}>
          <Settings /> Settings
        </DropdownMenuItem>
        <DropdownMenuItem
          onSelect={() => {
            logout();
            navigate("/login", { replace: true });
          }}
        >
          <LogOut /> Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

export const Topbar = ({ onOpenMenu }: { onOpenMenu: () => void }) => {
  const { user, organization } = useAuth();
  return (
    <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center gap-2 border-b border-border bg-sidebar/95 px-3 backdrop-blur sm:px-4">
      <Button variant="ghost" size="icon-sm" className="lg:hidden" onClick={onOpenMenu} aria-label="Open menu">
        <Menu />
      </Button>
      <Logo />
      <div className="ml-auto flex items-center gap-1 sm:gap-2">
        {user?.role === "super_admin" && <OrganizationSwitcher />}
        {/* Notifications belong to an organization (a Super Admin sees them once working in one) */}
        {organization && <NotificationBell />}
        <ThemeToggle />
        <UserMenu />
      </div>
    </header>
  );
};
