import type { ComponentProps, ReactNode } from "react";
import { Dialog as Primitive } from "radix-ui";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";

export const Dialog = Primitive.Root;
export const DialogTrigger = Primitive.Trigger;
export const DialogClose = Primitive.Close;

/** Centered on larger screens, a bottom sheet on phones. Focus is trapped while open. */
export const DialogContent = ({
  title,
  description,
  children,
  className,
  ...props
}: Omit<ComponentProps<typeof Primitive.Content>, "title"> & { title: ReactNode; description?: ReactNode }) => (
  <Primitive.Portal>
    <Primitive.Overlay className="fixed inset-0 z-40 bg-black/50" />
    <Primitive.Content
      className={cn(
        "fixed inset-x-0 bottom-0 z-50 max-h-[90dvh] overflow-y-auto rounded-t-xl border border-border bg-surface p-5 shadow-xl sm:inset-auto sm:left-1/2 sm:top-1/2 sm:w-full sm:max-w-md sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-lg",
        className,
      )}
      {...props}
    >
      <div className="mb-4 pr-8">
        <Primitive.Title className="text-base font-semibold">{title}</Primitive.Title>
        {description ? (
          <Primitive.Description className="mt-1 text-sm text-muted-foreground">{description}</Primitive.Description>
        ) : (
          <Primitive.Description className="sr-only">{title}</Primitive.Description>
        )}
      </div>
      {children}
      <Primitive.Close className="absolute right-3 top-3 rounded-md p-1.5 text-muted-foreground hover:bg-surface-muted" aria-label="Close">
        <X className="size-4" />
      </Primitive.Close>
    </Primitive.Content>
  </Primitive.Portal>
);

export const DialogFooter = ({ className, ...props }: ComponentProps<"div">) => (
  <div className={cn("mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end", className)} {...props} />
);
