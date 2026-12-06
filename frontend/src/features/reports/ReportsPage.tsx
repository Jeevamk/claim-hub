import { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Download } from "lucide-react";
import { ChartOrTable, Legend, Meter, StackedColumns } from "@/components/charts/charts";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState, ErrorAlert, Skeleton } from "@/components/ui/feedback";
import { PageHeader } from "@/components/ui/page";
import { Select } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api, errorMessage } from "@/lib/api";
import { cn, formatMoney } from "@/lib/utils";
import { ReportFiltersBar, STATUS_SERIES, useReportFilters } from "./filters";

interface VolumeReport {
  interval: "day" | "week" | "month";
  buckets: Array<{ period: string; total: number; pending: number; approved: number; rejected: number }>;
}

interface ProductRow {
  productId: string;
  productName: string;
  productCode: string;
  insuranceType: string;
  claims: number;
  pending: number;
  approved: number;
  rejected: number;
  approvalRate: number | null;
  averageProcessingHours: number | null;
  minProcessingHours: number | null;
  maxProcessingHours: number | null;
  requestedAmount: number;
  approvedAmount: number;
  averageClaimAmount: number | null;
}

const periodLabel = (iso: string, interval: VolumeReport["interval"]) => {
  const date = new Date(`${iso}T00:00:00Z`);
  const options: Intl.DateTimeFormatOptions =
    interval === "month" ? { month: "short", year: "2-digit", timeZone: "UTC" } : { day: "numeric", month: "short", timeZone: "UTC" };
  return new Intl.DateTimeFormat(undefined, options).format(date);
};
const hours = (value: number | null) => (value === null ? "—" : value < 48 ? `${Math.round(value)} h` : `${(value / 24).toFixed(1)} d`);

export const ReportsPage = () => {
  const filters = useReportFilters("90");
  const interval = (filters.values.interval || (filters.values.period === "7" || filters.values.period === "30" ? "day" : filters.values.period === "90" ? "week" : "month")) as VolumeReport["interval"];

  const volume = useQuery({
    queryKey: ["reports", "volume", filters.query, interval],
    queryFn: ({ signal }) => api.get<VolumeReport>("/reports/volume", { ...filters.query, interval }, signal),
    placeholderData: keepPreviousData,
  });
  const products = useQuery({
    queryKey: ["reports", "products", filters.query],
    queryFn: ({ signal }) => api.get<ProductRow[]>("/reports/products", filters.query, signal),
    placeholderData: keepPreviousData,
  });
  const [exporting, setExporting] = useState(false);

  const exportCsv = async () => {
    setExporting(true);
    try {
      const { blob, fileName } = await api.blob("/reports/products", { ...filters.query, format: "csv" });
      const url = URL.createObjectURL(blob);
      Object.assign(document.createElement("a"), { href: url, download: fileName ?? "claims-by-product.csv" }).click();
      URL.revokeObjectURL(url);
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setExporting(false);
    }
  };

  const buckets = volume.data?.buckets ?? [];
  const columns = buckets.map((b) => ({ label: periodLabel(b.period, interval), values: { approved: b.approved, rejected: b.rejected, pending: b.pending } }));

  return (
    <>
      <PageHeader title="Reports" description="Claims by submission date. Drafts are never counted." />
      <ReportFiltersBar filters={filters}>
        <Select value={interval} onChange={(e) => filters.set({ interval: e.target.value })} aria-label="Group by" className="sm:w-36">
          <option value="day">By day</option>
          <option value="week">By week</option>
          <option value="month">By month</option>
        </Select>
      </ReportFiltersBar>

      <div className="grid gap-4">
        <Card>
          <CardHeader>
            <div>
              <CardTitle>Claims submitted</CardTitle>
              <CardDescription>Per {interval}, split by where each claim stands today</CardDescription>
            </div>
            <Legend series={STATUS_SERIES} />
          </CardHeader>
          <CardContent className={cn("transition-opacity", volume.isFetching && volume.data && "opacity-60")}>
            {volume.isError ? (
              <ErrorAlert message={errorMessage(volume.error)} />
            ) : !volume.data ? (
              <Skeleton className="h-56" />
            ) : !buckets.length ? (
              <EmptyState title="No claims in this period" className="py-8" />
            ) : (
              <ChartOrTable
                chart={<StackedColumns data={columns} series={STATUS_SERIES} />}
                table={
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Period</TableHead>
                        {STATUS_SERIES.map((s) => (
                          <TableHead key={s.key} className="text-right">
                            {s.label}
                          </TableHead>
                        ))}
                        <TableHead className="text-right">Total</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {buckets.map((b) => (
                        <TableRow key={b.period}>
                          <TableCell>{periodLabel(b.period, interval)}</TableCell>
                          <TableCell className="text-right tabular-nums">{b.approved}</TableCell>
                          <TableCell className="text-right tabular-nums">{b.rejected}</TableCell>
                          <TableCell className="text-right tabular-nums">{b.pending}</TableCell>
                          <TableCell className="text-right font-medium tabular-nums">{b.total}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                }
              />
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div>
              <CardTitle>By product</CardTitle>
              <CardDescription>Approval rate = approved ÷ decided claims. Processing time = submission to decision.</CardDescription>
            </div>
            <Button variant="outline" size="sm" onClick={exportCsv} loading={exporting} disabled={!products.data?.length}>
              <Download /> Export CSV
            </Button>
          </CardHeader>
          <CardContent className={cn("transition-opacity", products.isFetching && products.data && "opacity-60")}>
            {products.isError ? (
              <ErrorAlert message={errorMessage(products.error)} />
            ) : !products.data ? (
              <Skeleton className="h-40" />
            ) : !products.data.length ? (
              <EmptyState title="No claims in this period" className="py-8" />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Product</TableHead>
                    <TableHead className="text-right">Claims</TableHead>
                    <TableHead>Approval rate</TableHead>
                    <TableHead className="text-right">Avg. time</TableHead>
                    <TableHead className="hidden text-right lg:table-cell">Fastest / slowest</TableHead>
                    <TableHead className="text-right">Requested</TableHead>
                    <TableHead className="text-right">Approved</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {products.data.map((row) => (
                    <TableRow key={row.productId}>
                      <TableCell>
                        <p className="font-medium">{row.productName}</p>
                        <p className="text-xs text-muted-foreground">
                          {row.approved} approved · {row.rejected} rejected · {row.pending} waiting
                        </p>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{row.claims}</TableCell>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <Meter value={row.approvalRate} label={`${row.productName} approval rate`} />
                          <span className="tabular-nums">{row.approvalRate === null ? "—" : `${row.approvalRate}%`}</span>
                        </div>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{hours(row.averageProcessingHours)}</TableCell>
                      <TableCell className="hidden text-right tabular-nums text-muted-foreground lg:table-cell">
                        {hours(row.minProcessingHours)} / {hours(row.maxProcessingHours)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{formatMoney(row.requestedAmount)}</TableCell>
                      <TableCell className="text-right tabular-nums">{formatMoney(row.approvedAmount)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      </div>
    </>
  );
};
