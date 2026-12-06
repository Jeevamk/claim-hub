import type { HTMLAttributes, ReactNode } from "react";
import { AlertCircle, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

export const Spinner = ({ className, label = "Loading" }: { className?: string; label?: string }) => (
  <Loader2 className={cn("size-5 animate-spin text-muted-foreground", className)} role="status" aria-label={label} />
);

export const FullPageSpinner = () => (
  <div className="grid min-h-dvh place-items-center bg-background">
    <Spinner className="size-6" />
  </div>
);

export const Skeleton = ({ className, ...props }: HTMLAttributes<HTMLDivElement>) => (
  <div className={cn("animate-pulse rounded-md bg-surface-muted", className)} {...props} />
);

export const EmptyState = ({
  icon,
  title,
  description,
  action,
  className,
}: {
  icon?: ReactNode;
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
}) => (
  <div className={cn("flex flex-col items-center justify-center gap-2 px-6 py-12 text-center", className)}>
    {icon && <div className="mb-1 text-muted-foreground [&_svg]:size-8">{icon}</div>}
    <p className="font-medium">{title}</p>
    {description && <p className="max-w-sm text-sm text-muted-foreground">{description}</p>}
    {action && <div className="mt-3">{action}</div>}
  </div>
);

export const ErrorAlert = ({ title = "Something went wrong", message, action }: { title?: string; message: string; action?: ReactNode }) => (
  <div role="alert" className="flex items-start gap-3 rounded-md border border-danger/40 bg-danger-soft px-4 py-3 text-sm">
    <AlertCircle className="mt-0.5 size-4 shrink-0 text-danger" />
    <div className="flex-1">
      <p className="font-medium text-danger">{title}</p>
      <p className="text-foreground/80">{message}</p>
    </div>
    {action}
  </div>
);
