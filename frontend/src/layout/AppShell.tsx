import { Suspense, useState } from "react";
import { Outlet } from "react-router";
import { Spinner } from "@/components/ui/feedback";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { Logo } from "./Logo";
import { SidebarNav } from "./Sidebar";
import { Topbar } from "./Topbar";

/**
 * Top bar + left navigation + page content, as in the design.
 * Laptop and up: the sidebar is always visible. Tablet and phone: it opens as a drawer.
 */
export const AppShell = () => {
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <div className="flex min-h-dvh flex-col">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-50 focus:rounded-md focus:bg-surface focus:px-3 focus:py-2">
        Skip to content
      </a>
      <Topbar onOpenMenu={() => setMenuOpen(true)} />

      <div className="flex flex-1">
        <aside className="sticky top-14 hidden h-[calc(100dvh-3.5rem)] w-56 shrink-0 overflow-y-auto border-r border-border bg-sidebar lg:block">
          <SidebarNav />
        </aside>

        <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
          <SheetContent>
            <SheetTitle className="sr-only">Menu</SheetTitle>
            <div className="flex h-14 items-center border-b border-border px-4">
              <Logo />
            </div>
            <div className="flex-1 overflow-y-auto">
              <SidebarNav onNavigate={() => setMenuOpen(false)} />
            </div>
          </SheetContent>
        </Sheet>

        <main id="main" className="min-w-0 flex-1 px-4 py-5 sm:px-6 sm:py-6">
          <div className="mx-auto w-full max-w-[1400px]">
            <Suspense
              fallback={
                <div className="grid min-h-[40vh] place-items-center">
                  <Spinner />
                </div>
              }
            >
              <Outlet />
            </Suspense>
          </div>
        </main>
      </div>
    </div>
  );
};
