import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { ChevronRight, ClipboardList, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState, ErrorAlert, Skeleton } from "@/components/ui/feedback";
import { PageHeader } from "@/components/ui/page";
import { Pagination } from "@/components/ui/pagination";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useListParams } from "@/hooks/useListParams";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { errorMessage } from "@/lib/api";
import { formatDate, formatMoney } from "@/lib/utils";
import { useClaim, useClaims } from "./api";
import { ClaimTimeline } from "./ClaimTimeline";
import { StatusBadge } from "./status";
import type { ClaimSummary } from "./types";

/** The customer's claims, with the selected one's progress underneath (as in the design). */
export const MyClaimsPage = () => {
  const navigate = useNavigate();
  const wide = useMediaQuery("(min-width: 768px)");
  const { page, set } = useListParams([]);
  const claims = useClaims({ page, limit: 10, sort: "-createdAt" });
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const rows = claims.data?.data ?? [];
  const selected = rows.find((row) => row._id === selectedId) ?? rows.find((row) => row.status !== "draft");
  const open = (row: ClaimSummary) => (row.status === "draft" ? navigate(`/claims/${row._id}/edit`) : wide ? setSelectedId(row._id) : navigate(`/claims/${row._id}`));

  return (
    <>
      <PageHeader
        title="My claims"
        actions={
          <Button asChild>
            <Link to="/claims/new">
              <Plus /> New claim
            </Link>
          </Button>
        }
      />

      {claims.isError && <ErrorAlert message={errorMessage(claims.error)} />}
      {claims.isPending ? (
        <Skeleton className="h-48" />
      ) : rows.length === 0 ? (
        <Card>
          <EmptyState
            icon={<ClipboardList />}
            title="No claims yet"
            description="When something happens, start a claim against one of your policies."
            action={
              <Button asChild>
                <Link to="/claims/new">Start a claim</Link>
              </Button>
            }
          />
        </Card>
      ) : (
        <div className="grid gap-4">
          <div>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Claim ID</TableHead>
                  <TableHead>Product</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                  <TableHead className="hidden sm:table-cell">Last update</TableHead>
                  <TableHead>
                    <span className="sr-only">Open</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((row) => (
                  <TableRow key={row._id} data-selected={wide && selected?._id === row._id} className="cursor-pointer" onClick={() => open(row)}>
                    <TableCell className="font-medium">{row.claimNumber ?? "Draft"}</TableCell>
                    <TableCell>{row.productId?.name}</TableCell>
                    <TableCell>
                      <StatusBadge status={row.status} />
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{formatMoney(row.amount, row.currency)}</TableCell>
                    <TableCell className="hidden text-muted-foreground sm:table-cell">{formatDate(row.updatedAt)}</TableCell>
                    <TableCell className="text-right">
                      <Link
                        to={row.status === "draft" ? `/claims/${row._id}/edit` : `/claims/${row._id}`}
                        onClick={(e) => e.stopPropagation()}
                        className="inline-flex items-center gap-1 text-sm text-primary hover:underline"
                      >
                        {row.status === "draft" ? "Continue" : row.status === "info_requested" ? "Reply" : "View"}
                        <ChevronRight className="size-4" aria-hidden />
                      </Link>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            {claims.data && <Pagination meta={claims.data.meta} onPageChange={(next) => set({ page: next })} />}
          </div>

          {wide && selected && <ClaimProgressCard summary={selected} />}
        </div>
      )}
    </>
  );
};

const ClaimProgressCard = ({ summary }: { summary: ClaimSummary }) => {
  const detail = useClaim(summary._id);
  return (
    <Card>
      <CardContent className="grid gap-6 md:grid-cols-2">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="font-semibold">{summary.claimNumber}</h2>
            <StatusBadge status={summary.status} />
          </div>
          <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
            <dt className="text-muted-foreground">Product</dt>
            <dd>{summary.productId?.name}</dd>
            <dt className="text-muted-foreground">Claim amount</dt>
            <dd>{formatMoney(summary.amount, summary.currency)}</dd>
            <dt className="text-muted-foreground">Incident date</dt>
            <dd>{formatDate(summary.incidentDate)}</dd>
            <dt className="text-muted-foreground">Submitted</dt>
            <dd>{formatDate(summary.submittedAt)}</dd>
          </dl>
          <Button asChild variant="outline" size="sm" className="mt-4">
            <Link to={`/claims/${summary._id}`}>Open claim</Link>
          </Button>
        </div>
        <div className="md:border-l md:border-border md:pl-6">
          <h3 className="mb-3 text-sm font-semibold">Progress</h3>
          {detail.data ? <ClaimTimeline history={detail.data.history} /> : <Skeleton className="h-24" />}
        </div>
      </CardContent>
    </Card>
  );
};
