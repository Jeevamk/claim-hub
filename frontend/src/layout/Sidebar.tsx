import { Link, useLocation } from "react-router";
import { useAuth } from "@/auth/AuthProvider";
import { cn } from "@/lib/utils";
import { visibleNavigation, type NavSection } from "./navigation";

/** The most specific item matching the URL is active (/claims/assigned beats /claims). */
const activePath = (sections: NavSection[], pathname: string) =>
  sections
    .flatMap((section) => section.items.map((item) => item.to))
    .filter((to) => pathname === to || pathname.startsWith(`${to}/`))
    .sort((a, b) => b.length - a.length)[0];

export const SidebarNav = ({ onNavigate }: { onNavigate?: () => void }) => {
  const { user, permissions, organization } = useAuth();
  const { pathname } = useLocation();
  if (!user) return null;

  const sections = visibleNavigation(user.role, permissions, Boolean(organization));
  const active = activePath(sections, pathname);

  return (
    <nav aria-label="Main" className="flex flex-col gap-4 p-3">
      {sections.map((section, i) => (
        <div key={section.title ?? i} className="flex flex-col gap-0.5">
          {section.title && (
            <p className="px-2.5 pb-1 text-[11px] font-medium uppercase tracking-wider text-muted-foreground/80">{section.title}</p>
          )}
          {section.items.map((item) => {
            const isActive = item.to === active;
            return (
              <Link
                key={item.to}
                to={item.to}
                onClick={onNavigate}
                aria-current={isActive ? "page" : undefined}
                className={cn(
                  "flex items-center gap-2.5 rounded-md px-2.5 py-2 text-[13px] text-foreground/80 transition-colors hover:bg-surface-muted hover:text-foreground",
                  isActive && "bg-accent font-medium text-accent-foreground hover:bg-accent hover:text-accent-foreground",
                )}
              >
                <item.icon className="size-4 shrink-0" aria-hidden />
                <span className="truncate">{item.label}</span>
              </Link>
            );
          })}
        </div>
      ))}
    </nav>
  );
};
