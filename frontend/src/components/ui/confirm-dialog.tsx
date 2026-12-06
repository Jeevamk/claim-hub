import { useCallback, useState, type ReactNode } from "react";
import { AlertTriangle } from "lucide-react";
import { Button } from "./button";
import { Dialog, DialogContent, DialogFooter } from "./dialog";

export interface ConfirmOptions {
  title: string;
  description: ReactNode;
  confirmLabel: string;
  /** "danger" for destructive actions (red button and warning icon) */
  tone?: "danger" | "primary";
  /** Runs when confirmed; the dialog shows a spinner and closes only if it succeeds */
  action: () => Promise<unknown>;
}

/**
 * Themed replacement for window.confirm:
 *   const { confirm, dialog } = useConfirm();
 *   confirm({ title, description, confirmLabel, tone: "danger", action: () => mutateAsync() });
 *   ...render {dialog} once in the component.
 * Unlike the browser box it matches the app (light and dark), keeps focus inside,
 * and stays open with a spinner while the action runs, so a failure is not lost.
 */
export const useConfirm = () => {
  const [options, setOptions] = useState<ConfirmOptions | null>(null);
  const [running, setRunning] = useState(false);

  const confirm = useCallback((next: ConfirmOptions) => setOptions(next), []);
  const close = () => !running && setOptions(null);

  const run = async () => {
    if (!options) return;
    setRunning(true);
    try {
      await options.action();
      setOptions(null);
    } catch {
      // The action reports its own error (toast); keep the dialog open to retry or cancel
    } finally {
      setRunning(false);
    }
  };

  const danger = options?.tone !== "primary";
  const dialog = (
    <Dialog open={Boolean(options)} onOpenChange={(open) => !open && close()}>
      {options && (
        <DialogContent
          title={
            <span className="flex items-center gap-2">
              {danger && <AlertTriangle className="size-5 text-danger" aria-hidden />}
              {options.title}
            </span>
          }
          description={options.description}
        >
          <DialogFooter className="mt-2">
            <Button variant="outline" onClick={close} disabled={running}>
              Cancel
            </Button>
            <Button variant={danger ? "danger" : "primary"} onClick={run} loading={running}>
              {options.confirmLabel}
            </Button>
          </DialogFooter>
        </DialogContent>
      )}
    </Dialog>
  );

  return { confirm, dialog };
};
