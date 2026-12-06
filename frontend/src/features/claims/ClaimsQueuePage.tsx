import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { Inbox, Search } from "lucide-react";
import { CLAIM_PRIORITIES } from "@claimhub/shared";
import { useAuth } from "@/auth/AuthProvider";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState, ErrorAlert, Skeleton } from "@/components/ui/feedback";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page";
import { Pagination } from "@/components/ui/pagination";
import { Select } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useDebouncedValue, useListParams } from "@/hooks/useListParams";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { api, errorMessage } from "@/lib/api";
import { formatDate, formatMoney } from "@/lib/utils";
import { useClaim, useClaims, type ClaimListQuery } from "./api";
import { DecisionPanel } from "./DecisionPanel";
import { DueBadge, PRIORITY_LABELS, PriorityBadge, STATUS_LABELS, StatusBadge } from "./status";
import type { ClaimStatus, ClaimSummary } from "./types";

const PAGE_SIZE = 20;
const SUBMITTED: ClaimStatus[] = ["in_review", "info_requested", "approved", "rejected"];
const FILTERS = ["view", "search", "status", "productId", "priority", "sort"] as const;

/**
 * Staff work queue: "Intake queue" for officers, "Review queue" for reviewers,
 * "Claims" for admins. Search, filters and paging run on the server; the
 * filter state lives in the URL.
 */
export const ClaimsQueuePage = ({ assignedOnly = false }: { assignedOnly?: boolean }) => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const wide = useMediaQuery("(min-width: 1280px)");
  const { values, page, set } = useListParams(FILTERS);
  const [search, setSearch] = useState(values.search);
  const debouncedSearch = useDebouncedValue(search);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  useEffect(() => {
    if (debouncedSearch !== values.search) set({ search: debouncedSearch });
  }, [debouncedSearch, values.search, set]);

  // Officers and reviewers start on the claims waiting for them; admins act on no stage
  const canWorkStages = user?.role === "claims_officer" || user?.role === "reviewer";
  const view = assignedOnly ? "assigned" : values.view || (canWorkStages ? "actionable" : "all");

  const query: ClaimListQuery = {
    page,
    limit: PAGE_SIZE,
    search: values.search || undefined,
    status: values.status ? [values.status] : undefined,
    productId: values.productId || undefined,
    priority: values.priority || undefined,
    queue: view === "all" ? undefined : (view as "actionable" | "assigned"),
    sort: values.sort || (view === "actionable" ? "dueAt" : "-submittedAt"),
  };
  const claims = useClaims(query);
  const products = useQuery({
    queryKey: ["products", "options"],
    queryFn: () => api.page<{ _id: string; name: string }>("/products", { limit: 100 }),
    staleTime: 5 * 60_000,
  });

  const rows = claims.data?.data ?? [];
  const selected = rows.find((row) => row._id === selectedId) ?? (wide ? rows[0] : undefined);

  const title = assignedOnly
    ? user?.role === "reviewer"
      ? "My reviews"
      : "Assigned to me"
    : user?.role === "claims_officer"
      ? "Intake queue"
      : user?.role === "reviewer"
        ? "Review queue"
        : "Claims";

  const openRow = (row: ClaimSummary) => (wide ? setSelectedId(row._id) : navigate(`/claims/${row._id}`));

  return (
    <>
      <PageHeader title={title} />

      {!assignedOnly && canWorkStages && (
        <Tabs value={view} onValueChange={(next) => set({ view: next === "actionable" ? null : next, status: null })} className="mb-4">
          <TabsList>
            <TabsTrigger value="actionable">Needs my action</TabsTrigger>
            <TabsTrigger value="all">All claims</TabsTrigger>
          </TabsList>
        </Tabs>
      )}

      <div className="mb-4 grid gap-2 sm:grid-cols-2 lg:flex lg:flex-wrap">
        <div className="relative sm:col-span-2 lg:w-80">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by claim ID or customer…"
            aria-label="Search claims"
            className="pl-9"
          />
        </div>
        {view !== "actionable" && (
          <Select value={values.status} onChange={(e) => set({ status: e.target.value })} aria-label="Status" className="lg:w-40">
            <option value="">All statuses</option>
            {SUBMITTED.map((status) => (
              <option key={status} value={status}>
                {STATUS_LABELS[status]}
              </option>
            ))}
          </Select>
        )}
        <Select value={values.productId} onChange={(e) => set({ productId: e.target.value })} aria-label="Product" className="lg:w-48">
          <option value="">All products</option>
          {products.data?.data.map((product) => (
            <option key={product._id} value={product._id}>
              {product.name}
            </option>
          ))}
        </Select>
        <Select value={values.priority} onChange={(e) => set({ priority: e.target.value })} aria-label="Priority" className="lg:w-36">
          <option value="">Any priority</option>
          {CLAIM_PRIORITIES.map((priority) => (
            <option key={priority} value={priority}>
              {PRIORITY_LABELS[priority]}
            </option>
          ))}
        </Select>
        <Select value={query.sort} onChange={(e) => set({ sort: e.target.value })} aria-label="Sort" className="lg:w-44">
          <option value="dueAt">Deadline (soonest)</option>
          <option value="-submittedAt">Newest first</option>
          <option value="submittedAt">Oldest first</option>
          <option value="-amount">Amount (highest)</option>
        </Select>
      </div>

      {claims.isError && <ErrorAlert message={errorMessage(claims.error)} action={<Button size="sm" variant="outline" onClick={() => claims.refetch()}>Retry</Button>} />}

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0">
          {claims.isPending ? (
            <Skeleton className="h-80" />
          ) : rows.length === 0 ? (
            <Card>
              <EmptyState
                icon={<Inbox />}
                title={view === "actionable" ? "Nothing waiting for you" : "No claims found"}
                description={view === "actionable" ? "New claims for your role appear here." : "Try other filters or search words."}
              />
            </Card>
          ) : (
            <>
              <Table aria-busy={claims.isFetching}>
                <TableHeader>
                  <TableRow>
                    <TableHead>Claim ID</TableHead>
                    <TableHead>Customer</TableHead>
                    <TableHead>Product</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="hidden md:table-cell">Stage</TableHead>
                    <TableHead className="text-right">Amount</TableHead>
                    <TableHead className="hidden lg:table-cell">{view === "actionable" ? "Deadline" : "Submitted"}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((row) => (
                    <TableRow
                      key={row._id}
                      data-selected={wide && selected?._id === row._id}
                      className="cursor-pointer"
                      onClick={() => openRow(row)}
                    >
                      <TableCell className="font-medium">
                        <Link to={`/claims/${row._id}`} onClick={(e) => e.stopPropagation()} className="hover:text-primary hover:underline">
                          {row.claimNumber}
                        </Link>
                      </TableCell>
                      <TableCell className="max-w-40 truncate">{row.customerId?.name}</TableCell>
                      <TableCell>{row.productId?.name}</TableCell>
                      <TableCell>
                        <div className="flex items-center gap-1.5">
                          <StatusBadge status={row.status} />
                          <PriorityBadge priority={row.priority} />
                        </div>
                      </TableCell>
                      <TableCell className="hidden text-muted-foreground md:table-cell">{row.currentStage?.name ?? "—"}</TableCell>
                      <TableCell className="text-right tabular-nums">{formatMoney(row.amount, row.currency)}</TableCell>
                      <TableCell className="hidden lg:table-cell">
                        {view === "actionable" ? <DueBadge dueAt={row.dueAt} /> : <span className="text-muted-foreground">{formatDate(row.submittedAt)}</span>}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              {claims.data && <Pagination meta={claims.data.meta} onPageChange={(next) => set({ page: next })} />}
            </>
          )}
        </div>

        {wide && selected && <ClaimPreview id={selected._id} summary={selected} />}
      </div>
    </>
  );
};

/** The design's side card: key facts and the decision buttons without leaving the queue. */
const ClaimPreview = ({ id, summary }: { id: string; summary: ClaimSummary }) => {
  const detail = useClaim(id);
  return (
    <Card className="sticky top-20 self-start">
      <CardContent className="grid gap-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-semibold">{summary.claimNumber}</h2>
          <StatusBadge status={summary.status} />
        </div>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
          <dt className="text-muted-foreground">Product</dt>
          <dd className="text-right">{summary.productId?.name}</dd>
          <dt className="text-muted-foreground">Customer</dt>
          <dd className="truncate text-right">{summary.customerId?.name}</dd>
          <dt className="text-muted-foreground">Policy no.</dt>
          <dd className="text-right">{detail.data?.claim.policyId.policyNumber ?? "…"}</dd>
          <dt className="text-muted-foreground">Incident date</dt>
          <dd className="text-right">{formatDate(summary.incidentDate)}</dd>
          <dt className="text-muted-foreground">Claim amount</dt>
          <dd className="text-right font-medium">{formatMoney(summary.amount, summary.currency)}</dd>
          {summary.currentStage && (
            <>
              <dt className="text-muted-foreground">Stage</dt>
              <dd className="text-right">{summary.currentStage.name}</dd>
            </>
          )}
        </dl>
        {detail.data ? <DecisionPanel detail={detail.data} compact /> : <Skeleton className="h-20" />}
        <Button asChild variant="outline">
          <Link to={`/claims/${id}`}>Open claim</Link>
        </Button>
      </CardContent>
    </Card>
  );
};
