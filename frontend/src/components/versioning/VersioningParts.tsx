import { useState } from "react";
import { AlertTriangle, CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/feedback";
import { Field, Textarea } from "@/components/ui/input";
import { formatDateTime } from "@/lib/utils";

/*
 * Pieces shared by the form and workflow builders, which follow the same
 * draft -> publish -> immutable version rules on the server.
 */

export /** All current problems in one line; each one jumps to the part it is about. */
const IssueBar = ({ issues, onSelect }: { issues: Array<{ message: string; target?: string }>; onSelect: (key?: string) => void }) => {
  if (!issues.length) {
    return (
      <p className="flex items-center gap-1.5 text-sm text-success">
        <CheckCircle2 className="size-4" /> No problems found
      </p>
    );
  }
  return (
    <details className="rounded-md border border-danger/40 bg-danger-soft px-3 py-2 text-sm" open={issues.length <= 3}>
      <summary className="flex cursor-pointer items-center gap-1.5 font-medium text-danger">
        <AlertTriangle className="size-4" /> {issues.length} problem{issues.length === 1 ? "" : "s"} to fix before publishing
      </summary>
      <ul className="mt-2 grid gap-1">
        {issues.map((issue, i) => (
          <li key={i}>
            <button type="button" onClick={() => onSelect(issue.target)} className="text-left text-foreground/90 hover:underline">
              {issue.message}
            </button>
          </li>
        ))}
      </ul>
    </details>
  );
};


export const PublishDialog = ({
  open,
  onOpenChange,
  onPublish,
  loading,
  nextVersion,
  description,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPublish: (note: string) => void;
  loading: boolean;
  nextVersion: number;
  description: string;
}) => {
  const [note, setNote] = useState("");
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={`Publish version ${nextVersion}`} description={description}>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            onPublish(note.trim());
          }}
        >
          <Field id="change-note" label="What changed? (optional)">
            <Textarea id="change-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Added a question about the vehicle's condition" />
          </Field>
          <DialogFooter>
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={loading}>
              Publish
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};


export interface VersionSummary {
  _id: string;
  version: number;
  changeNote?: string;
  publishedAt: string;
}

/** The published versions of a form or workflow (they never change once published). */
export const VersionsDialog = ({
  open,
  onOpenChange,
  versions,
  loading,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  versions: VersionSummary[] | undefined;
  loading: boolean;
}) => (
  <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent title="Published versions" description="Versions never change once published.">
      {loading ? (
        <Skeleton className="h-24" />
      ) : !versions?.length ? (
        <p className="text-sm text-muted-foreground">Not published yet.</p>
      ) : (
        <ol className="grid gap-2">
          {versions.map((version) => (
            <li key={version._id} className="rounded-md border border-border px-3 py-2 text-sm">
              <p className="font-medium">Version {version.version}</p>
              <p className="text-xs text-muted-foreground">{formatDateTime(version.publishedAt)}</p>
              {version.changeNote && <p className="mt-1">{version.changeNote}</p>}
            </li>
          ))}
        </ol>
      )}
    </DialogContent>
  </Dialog>
);
