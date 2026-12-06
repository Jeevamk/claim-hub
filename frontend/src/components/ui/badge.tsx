import type { HTMLAttributes } from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

/** Small tinted label with a soft outline, as in the design's status chips. */
const badgeVariants = cva("inline-flex items-center gap-1 whitespace-nowrap rounded-md border px-2 py-0.5 text-xs font-medium", {
  variants: {
    tone: {
      neutral: "border-border bg-surface-muted text-muted-foreground",
      primary: "border-primary/40 bg-accent text-accent-foreground",
      success: "border-success/40 bg-success-soft text-success",
      warning: "border-warning/40 bg-warning-soft text-warning",
      danger: "border-danger/40 bg-danger-soft text-danger",
      info: "border-info/40 bg-info-soft text-info",
    },
  },
  defaultVariants: { tone: "neutral" },
});

export type BadgeTone = NonNullable<VariantProps<typeof badgeVariants>["tone"]>;

export const Badge = ({ className, tone, ...props }: HTMLAttributes<HTMLSpanElement> & VariantProps<typeof badgeVariants>) => (
  <span className={cn(badgeVariants({ tone }), className)} {...props} />
);
