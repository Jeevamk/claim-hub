import { Link } from "react-router";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ScrollText } from "lucide-react";
import { ROLE_LABELS, type Role } from "@claimhub/shared";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { EmptyState, ErrorAlert, Skeleton } from "@/components/ui/feedback";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page";
import { Pagination } from "@/components/ui/pagination";
import { Select } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useListParams } from "@/hooks/useListParams";
import { api, errorMessage } from "@/lib/api";
import { formatDateTime } from "@/lib/utils";

interface AuditEntry {
  _id: string;
  entityType: string;
  entityId: string;
  action: string;
  actorId: { _id: string; name: string; role: Role } | null;
  actorRole: string;
  changes: Array<{ field: string; from: unknown; to: unknown }>;
  details?: Record<string, unknown>;
  internal: boolean;
  at: string;
}

const ACTIONS = [
  "claim.created",
  "claim.answers_changed",
  "claim.submitted",
  "claim.rules_applied",
  "claim.stage_entered",
  "claim.stage_approved",
  "claim.approval_recorded",
  "claim.approved",
  "claim.rejected",
  "claim.info_requested",
  "claim.info_provided",
  "claim.escalated",
  "claim.assigned",
  "document.uploaded",
  "document.verified",
  "document.rejected",
  "document.commented",
  "document.deleted",
];

const actionLabel = (action: string) => action.replace(/^[a-z]+\./, "").replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
const show = (value: unknown) => (value === null || value === undefined || value === "" ? "empty" : typeof value === "object" ? JSON.stringify(value) : String(value));

/** Summary of what an entry recorded: field changes, or its most telling detail. */
const detailText = (entry: AuditEntry) => {
  if (entry.changes?.length) {
    const shown = entry.changes.slice(0, 3).map((c) => `${c.field}: ${show(c.from)} → ${show(c.to)}`);
    return `${shown.join("; ")}${entry.changes.length > 3 ? ` (+${entry.changes.length - 3} more)` : ""}`;
  }
  const d = entry.details ?? {};
  return [d.claimNumber, d.reason, d.message, d.note, d.name, d.toStage && `to ${d.toStage}`, d.assignee && `to ${d.assignee}`].filter(Boolean).join(" · ");
};

/** Every recorded change in the organization, newest first. Entries are append-only. */
export const AuditLogPage = () => {
  const { values, page, set } = useListParams(["action", "from", "to"]);
  const logs = useQuery({
    queryKey: ["audit", page, values],
    queryFn: ({ signal }) =>
      api.page<AuditEntry>(
        "/audit-logs",
        { page, limit: 25, action: values.action || undefined, from: values.from || undefined, to: values.to ? `${values.to}T23:59:59.999Z` : undefined },
        signal,
      ),
    placeholderData: keepPreviousData,
  });

  return (
    <>
      <PageHeader title="Audit log" description="Who did what and when. Written in the same transaction as each change and never edited." />
      <div className="mb-4 grid gap-2 sm:flex sm:flex-wrap" role="group" aria-label="Filters">
        <Select value={values.action} onChange={(e) => set({ action: e.target.value })} aria-label="Action" className="sm:w-56">
          <option value="">All actions</option>
          {ACTIONS.map((a) => (
            <option key={a} value={a}>
              {a}
            </option>
          ))}
        </Select>
        <Input type="date" value={values.from} onChange={(e) => set({ from: e.target.value })} aria-label="From date" className="sm:w-44" />
        <Input type="date" value={values.to} onChange={(e) => set({ to: e.target.value })} aria-label="To date" className="sm:w-44" />
      </div>

      {logs.isError && <ErrorAlert message={errorMessage(logs.error)} />}
      {logs.isPending ? (
        <Skeleton className="h-96" />
      ) : !logs.data?.data.length ? (
        <Card>
          <EmptyState icon={<ScrollText />} title="No entries match these filters" />
        </Card>
      ) : (
        <>
          <Table aria-busy={logs.isFetching}>
            <TableHeader>
              <TableRow>
                <TableHead>When</TableHead>
                <TableHead>Who</TableHead>
                <TableHead>What</TableHead>
                <TableHead>Details</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {logs.data.data.map((entry) => (
                <TableRow key={entry._id}>
                  <TableCell className="whitespace-nowrap text-muted-foreground">{formatDateTime(entry.at)}</TableCell>
                  <TableCell>
                    <p>{entry.actorId?.name ?? (entry.actorRole === "system" ? "ClaimHub (automatic)" : "Unknown")}</p>
                    <p className="text-xs text-muted-foreground">{ROLE_LABELS[entry.actorRole as Role] ?? entry.actorRole}</p>
                  </TableCell>
                  <TableCell>
                    <p className="font-medium">
                      {actionLabel(entry.action)}
                      {entry.internal && (
                        <Badge className="ml-2" tone="neutral">
                          Internal
                        </Badge>
                      )}
                    </p>
                    {entry.entityType === "claim" ? (
                      <Link to={`/claims/${entry.entityId}`} className="text-xs text-primary hover:underline">
                        Open claim
                      </Link>
                    ) : (
                      <p className="text-xs text-muted-foreground">{entry.entityType}</p>
                    )}
                  </TableCell>
                  <TableCell className="max-w-md truncate text-sm text-muted-foreground" title={detailText(entry)}>
                    {detailText(entry) || "—"}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <Pagination meta={logs.data.meta} onPageChange={(next) => set({ page: next })} />
        </>
      )}
    </>
  );
};
