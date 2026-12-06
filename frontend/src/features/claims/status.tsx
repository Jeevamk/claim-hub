import { AlertTriangle, ArrowUp, Clock } from "lucide-react";
import type { ClaimPriority } from "@claimhub/shared";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import type { ClaimStatus } from "./types";

export const STATUS_LABELS: Record<ClaimStatus, string> = {
  draft: "Draft",
  in_review: "In review",
  info_requested: "Info requested",
  approved: "Approved",
  rejected: "Rejected",
};

const STATUS_TONES: Record<ClaimStatus, BadgeTone> = {
  draft: "neutral",
  in_review: "primary",
  info_requested: "warning",
  approved: "success",
  rejected: "danger",
};

export const StatusBadge = ({ status }: { status: ClaimStatus }) => <Badge tone={STATUS_TONES[status]}>{STATUS_LABELS[status]}</Badge>;

export const PRIORITY_LABELS: Record<ClaimPriority, string> = { low: "Low", normal: "Normal", high: "High", urgent: "Urgent" };

/** Only unusual priorities get a badge, so they stand out. */
export const PriorityBadge = ({ priority }: { priority: ClaimPriority }) =>
  priority === "high" || priority === "urgent" ? (
    <Badge tone={priority === "urgent" ? "danger" : "warning"}>
      <ArrowUp className="size-3" aria-hidden />
      {PRIORITY_LABELS[priority]}
    </Badge>
  ) : null;

/** Time left on the stage's SLA: overdue in red, under a day in amber. */
export const DueBadge = ({ dueAt, now = Date.now() }: { dueAt: string | null; now?: number }) => {
  if (!dueAt) return null;
  const hours = (new Date(dueAt).getTime() - now) / 3_600_000;
  if (hours < 0) {
    return (
      <Badge tone="danger">
        <AlertTriangle className="size-3" aria-hidden />
        Overdue {formatHours(-hours)}
      </Badge>
    );
  }
  return (
    <Badge tone={hours <= 24 ? "warning" : "neutral"}>
      <Clock className="size-3" aria-hidden />
      Due in {formatHours(hours)}
    </Badge>
  );
};

const formatHours = (hours: number) => (hours < 1 ? "<1h" : hours < 48 ? `${Math.floor(hours)}h` : `${Math.floor(hours / 24)}d`);

export const flagLabel = (flag: string) => flag.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());
