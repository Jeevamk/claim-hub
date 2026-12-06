import type { ComponentProps } from "react";
import { Dialog } from "radix-ui";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";

/** A panel sliding in from the left (mobile navigation). Focus is trapped while open. */
export const Sheet = Dialog.Root;
export const SheetTitle = Dialog.Title;

export const SheetContent = ({ className, children, ...props }: ComponentProps<typeof Dialog.Content>) => (
  <Dialog.Portal>
    <Dialog.Overlay className="fixed inset-0 z-40 bg-black/50" />
    <Dialog.Content
      className={cn("fixed inset-y-0 left-0 z-50 flex w-72 max-w-[85vw] flex-col border-r border-border bg-sidebar shadow-xl", className)}
      aria-describedby={undefined}
      {...props}
    >
      {children}
      <Dialog.Close className="absolute right-3 top-3 rounded-md p-1.5 text-muted-foreground hover:bg-surface-muted" aria-label="Close menu">
        <X className="size-4" />
      </Dialog.Close>
    </Dialog.Content>
  </Dialog.Portal>
);
