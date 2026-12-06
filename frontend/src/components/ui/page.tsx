import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Title row of every screen: heading, optional subtitle, actions on the right (wrapping on mobile). */
export const PageHeader = ({
  title,
  description,
  actions,
  className,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) => (
  <div className={cn("mb-5 flex flex-wrap items-start justify-between gap-3", className)}>
    <div className="min-w-0">
      <h1 className="text-lg font-semibold tracking-tight sm:text-xl">{title}</h1>
      {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
    </div>
    {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
  </div>
);
