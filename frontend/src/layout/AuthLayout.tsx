import type { ReactNode } from "react";
import { Logo } from "./Logo";
import { ThemeToggle } from "./Topbar";

/** Frame for the signed-out pages: sign in, forgot password, reset password. */
export const AuthLayout = ({ children }: { children: ReactNode }) => (
  <div className="flex min-h-dvh flex-col bg-background">
    <header className="flex h-14 items-center justify-between px-4 sm:px-6">
      <Logo />
      <ThemeToggle />
    </header>
    <main className="flex flex-1 items-center justify-center px-4 py-8">{children}</main>
  </div>
);
