import { ROLE_LABELS, type Role } from "@claimhub/shared";
import { cn, formatDateTime } from "@/lib/utils";
import type { HistoryEntry } from "./types";

const text = (value: unknown) => (typeof value === "string" && value.trim() ? value : null);

/** Plain words for each audit action (customers only ever receive non-internal entries). */
const describe = (entry: HistoryEntry): { title: string; note?: string | null; tone?: "success" | "danger" | "warning" } => {
  const d = entry.details ?? {};
  switch (entry.action) {
    case "claim.created":
      return { title: "Draft started" };
    case "claim.answers_changed":
      return { title: `Answers updated (${entry.changes?.length ?? 0} field${entry.changes?.length === 1 ? "" : "s"})` };
    case "claim.submitted":
      return { title: `Submitted as ${text(d.claimNumber) ?? "a claim"}` };
    case "claim.rules_applied":
      return { title: "Business rules applied", note: Array.isArray(d.flags) && d.flags.length ? `Flags: ${d.flags.join(", ")}` : null };
    case "claim.stage_entered":
      return { title: `Moved to "${text(d.toStage) ?? "review"}"` };
    case "claim.stage_approved":
      return { title: `"${text(d.stage)}" approved, moved to "${text(d.toStage)}"`, note: text(d.note) };
    case "claim.approval_recorded":
      return { title: `Approval recorded in "${text(d.stage)}" (${d.approvals}/${d.required})`, note: text(d.note) };
    case "claim.approved":
      return { title: "Claim approved", note: text(d.note), tone: "success" };
    case "claim.rejected":
      return { title: "Claim rejected", note: text(d.reason), tone: "danger" };
    case "claim.info_requested":
      return { title: "More information requested", note: text(d.message), tone: "warning" };
    case "claim.info_provided":
      return { title: "Customer replied", note: text(d.message) };
    case "claim.escalated":
      return { title: `Escalated from "${text(d.stage)}"`, note: text(d.reason), tone: "warning" };
    case "claim.assigned":
      return { title: `Assigned to ${text(d.assignee) ?? "a team member"}` };
    case "document.uploaded":
      return { title: `Document uploaded: ${text(d.name)}` };
    case "document.verified":
      return { title: `Document verified: ${text(d.name)}`, tone: "success" };
    case "document.rejected":
      return { title: `Document rejected: ${text(d.name)}`, note: text(d.reason), tone: "danger" };
    case "document.commented":
      return { title: `Comment on ${text(d.name)}` };
    case "document.deleted":
      return { title: `Document removed: ${text(d.name)}` };
    default:
      return { title: entry.action.replace(/[._]/g, " ") };
  }
};

const actorName = (entry: HistoryEntry) =>
  entry.actorId?.name ?? (entry.actorRole === "system" ? "ClaimHub (automatic)" : (ROLE_LABELS[entry.actorRole as Role] ?? entry.actorRole));

/** Vertical progress line, as in the design's customer view. */
export const ClaimTimeline = ({ history }: { history: HistoryEntry[] }) => {
  if (!history.length) return <p className="text-sm text-muted-foreground">Nothing has happened yet.</p>;
  const entries = [...history].reverse(); // newest first

  return (
    <ol className="relative grid gap-4">
      {entries.map((entry, index) => {
        const { title, note, tone } = describe(entry);
        return (
          <li key={entry._id} className="relative flex gap-3">
            {index < entries.length - 1 && <span className="absolute left-[7px] top-5 h-[calc(100%+0.25rem)] w-px bg-border" aria-hidden />}
            <span
              className={cn(
                "relative mt-1 size-[15px] shrink-0 rounded-full border-2 bg-surface",
                index === 0 ? "border-primary bg-primary" : "border-input",
                tone === "success" && "border-success bg-success",
                tone === "danger" && "border-danger bg-danger",
                tone === "warning" && index === 0 && "border-warning bg-warning",
              )}
              aria-hidden
            />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium">
                {title}
                {entry.internal && <span className="ml-2 text-xs font-normal text-muted-foreground">(internal)</span>}
              </p>
              {note && <p className="mt-0.5 text-sm text-foreground/80">“{note}”</p>}
              <p className="mt-0.5 text-xs text-muted-foreground">
                {formatDateTime(entry.at)} · {actorName(entry)}
              </p>
            </div>
          </li>
        );
      })}
    </ol>
  );
};
