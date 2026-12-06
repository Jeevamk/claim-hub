import { Link } from "react-router";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { AlertTriangle, Clock, Timer } from "lucide-react";
import { SegmentedBar, StatTile } from "@/components/charts/charts";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState, ErrorAlert, Skeleton } from "@/components/ui/feedback";
import { PageHeader } from "@/components/ui/page";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { DueBadge, PriorityBadge } from "@/features/claims/status";
import { api, errorMessage } from "@/lib/api";
import { cn, formatMoney } from "@/lib/utils";
import type { ClaimPriority } from "@claimhub/shared";
import { ReportFiltersBar, STATUS_SERIES, useReportFilters } from "./filters";

interface Summary {
  claims: { total: number; pending: number; infoRequested: number; approved: number; rejected: number };
  amounts: { requested: number; approved: number };
  averageProcessingHours: number | null;
  deadlines: {
    withinHours: number;
    approaching: number;
    overdue: number;
    claims: Array<{ _id: string; claimNumber: string; dueAt: string; priority: ClaimPriority; amount: number | null; currentStage: { name: string } | null; overdue: boolean }>;
  };
}

const hours = (value: number | null) => (value === null ? "—" : value < 48 ? `${Math.round(value)} h` : `${(value / 24).toFixed(1)} days`);
const compactMoney = (value: number) => new Intl.NumberFormat(undefined, { style: "currency", currency: "USD", notation: "compact", maximumFractionDigits: 1 }).format(value);

/**
 * The dashboard answers "what needs attention?": one hero number (claims
 * waiting for a decision), the status split, and the claims closest to their
 * SLA deadline. Every figure comes from one aggregation on the server.
 */
export const DashboardPage = () => {
  const filters = useReportFilters("30");
  const summary = useQuery({
    queryKey: ["dashboard", filters.query],
    queryFn: ({ signal }) => api.get<Summary>("/dashboard/summary", filters.query, signal),
    // Refetching keeps the previous numbers on screen (dimmed) instead of flashing skeletons
    placeholderData: keepPreviousData,
  });
  const data = summary.data;

  return (
    <>
      <PageHeader title="Dashboard" description="Submitted claims only; drafts are never counted." />
      <ReportFiltersBar filters={filters} />

      {summary.isError && <ErrorAlert message={errorMessage(summary.error)} />}
      {!data ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-28" />
          ))}
        </div>
      ) : (
        <div className={cn("grid gap-4 transition-opacity", summary.isFetching && "opacity-60")} aria-busy={summary.isFetching}>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatTile hero label="Waiting for a decision" value={data.claims.pending.toLocaleString()} note={`${data.claims.infoRequested} waiting for the customer`} />
            <StatTile label="Claims submitted" value={data.claims.total.toLocaleString()} note={`${data.claims.approved} approved · ${data.claims.rejected} rejected`} />
            <StatTile label="Approved amount" value={compactMoney(data.amounts.approved)} note={`of ${compactMoney(data.amounts.requested)} requested`} />
            <StatTile label="Average time to decision" value={hours(data.averageProcessingHours)} note="From submission to approval or rejection" icon={<Timer className="size-3.5" aria-hidden />} />
          </div>

          <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
            <Card>
              <CardHeader>
                <div>
                  <CardTitle>Where claims stand</CardTitle>
                  <CardDescription>{data.claims.total} submitted claims in this period</CardDescription>
                </div>
              </CardHeader>
              <CardContent>
                <SegmentedBar
                  total={data.claims.total}
                  parts={STATUS_SERIES.map((s) => ({ ...s, value: data.claims[s.key as "approved" | "rejected" | "pending"] }))}
                />
                <dl className="mt-4 grid grid-cols-3 gap-2 text-sm">
                  {STATUS_SERIES.map((s) => (
                    <div key={s.key}>
                      <dt className="text-xs text-muted-foreground">{s.label}</dt>
                      <dd className="font-semibold tabular-nums">{data.claims[s.key as "approved" | "rejected" | "pending"]}</dd>
                    </div>
                  ))}
                </dl>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <div>
                  <CardTitle>Deadlines</CardTitle>
                  <CardDescription>Claims in review whose SLA ends within {data.deadlines.withinHours} hours, or has passed</CardDescription>
                </div>
                <div className="flex gap-4 text-sm">
                  <span className="flex items-center gap-1.5">
                    <AlertTriangle className="size-4 text-danger" aria-hidden />
                    <strong className="tabular-nums">{data.deadlines.overdue}</strong> overdue
                  </span>
                  <span className="flex items-center gap-1.5">
                    <Clock className="size-4 text-warning" aria-hidden />
                    <strong className="tabular-nums">{data.deadlines.approaching}</strong> due soon
                  </span>
                </div>
              </CardHeader>
              <CardContent>
                {data.deadlines.claims.length === 0 ? (
                  <EmptyState title="Nothing is close to its deadline" className="py-6" />
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Claim</TableHead>
                        <TableHead>Stage</TableHead>
                        <TableHead className="text-right">Amount</TableHead>
                        <TableHead>Deadline</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {data.deadlines.claims.map((claim) => (
                        <TableRow key={claim._id}>
                          <TableCell className="font-medium">
                            <Link to={`/claims/${claim._id}`} className="hover:text-primary hover:underline">
                              {claim.claimNumber}
                            </Link>
                            <span className="ml-1.5">
                              <PriorityBadge priority={claim.priority} />
                            </span>
                          </TableCell>
                          <TableCell className="text-muted-foreground">{claim.currentStage?.name ?? "—"}</TableCell>
                          <TableCell className="text-right tabular-nums">{formatMoney(claim.amount)}</TableCell>
                          <TableCell>
                            <DueBadge dueAt={claim.dueAt} />
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      )}
    </>
  );
};
