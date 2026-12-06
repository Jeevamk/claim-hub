import { useQuery } from "@tanstack/react-query";
import { INSURANCE_TYPES } from "@claimhub/shared";
import { Select } from "@/components/ui/select";
import type { Series } from "@/components/charts/charts";
import { useListParams } from "@/hooks/useListParams";
import { api } from "@/lib/api";

/** Status series used by every chart; the colour follows the status everywhere. */
export const STATUS_SERIES: Series[] = [
  { key: "approved", label: "Approved", color: "var(--chart-1)" },
  { key: "rejected", label: "Rejected", color: "var(--chart-2)" },
  { key: "pending", label: "Waiting for a decision", color: "var(--chart-3)" },
];

/** Submitted statuses only: drafts are never counted in figures. "Waiting" covers both in-review states. */
const STATUS_FILTERS = [
  { value: "in_review,info_requested", label: "Waiting for a decision" },
  { value: "in_review", label: "In review" },
  { value: "info_requested", label: "Waiting for the customer" },
  { value: "approved", label: "Approved" },
  { value: "rejected", label: "Rejected" },
];

const PERIODS = [
  { value: "7", label: "Last 7 days" },
  { value: "30", label: "Last 30 days" },
  { value: "90", label: "Last 90 days" },
  { value: "365", label: "Last 12 months" },
  { value: "all", label: "All time" },
];

const startOfDayUtc = (daysAgo: number) => {
  const date = new Date();
  date.setUTCHours(0, 0, 0, 0);
  date.setUTCDate(date.getUTCDate() - daysAgo);
  return date.toISOString();
};

/** Filter state in the URL, shared by the dashboard and reports so a link keeps the same slice. */
export const useReportFilters = (defaultPeriod = "90") => {
  const { values, set } = useListParams(["period", "type", "status", "product", "interval"]);
  const period = values.period || defaultPeriod;
  // Rounded to the start of the day: a value that changed every render would change
  // the query key every render and refetch forever
  const from = period === "all" ? undefined : startOfDayUtc(Number(period));
  return {
    values: { ...values, period },
    set,
    query: { from, insuranceType: values.type || undefined, status: values.status || undefined, productId: values.product || undefined },
  };
};

/** One row of filters above everything they scope, date range first. */
export const ReportFiltersBar = ({ filters, children }: { filters: ReturnType<typeof useReportFilters>; children?: React.ReactNode }) => {
  const products = useQuery({
    queryKey: ["products", "options"],
    queryFn: () => api.page<{ _id: string; name: string }>("/products", { limit: 100 }),
    staleTime: 5 * 60_000,
  });
  return (
    <div className="mb-5 grid gap-2 sm:flex sm:flex-wrap" role="group" aria-label="Filters">
      <Select value={filters.values.period} onChange={(e) => filters.set({ period: e.target.value })} aria-label="Date range" className="sm:w-44">
        {PERIODS.map((p) => (
          <option key={p.value} value={p.value}>
            {p.label}
          </option>
        ))}
      </Select>
      <Select value={filters.values.type} onChange={(e) => filters.set({ type: e.target.value })} aria-label="Insurance type" className="sm:w-44">
        <option value="">All insurance types</option>
        {INSURANCE_TYPES.map((t) => (
          <option key={t} value={t}>
            {t[0].toUpperCase() + t.slice(1)}
          </option>
        ))}
      </Select>
      <Select value={filters.values.status} onChange={(e) => filters.set({ status: e.target.value })} aria-label="Status" className="sm:w-48">
        <option value="">All statuses</option>
        {STATUS_FILTERS.map((s) => (
          <option key={s.value} value={s.value}>
            {s.label}
          </option>
        ))}
      </Select>
      <Select value={filters.values.product} onChange={(e) => filters.set({ product: e.target.value })} aria-label="Product" className="sm:w-52">
        <option value="">All products</option>
        {products.data?.data.map((p) => (
          <option key={p._id} value={p._id}>
            {p.name}
          </option>
        ))}
      </Select>
      {children}
    </div>
  );
};
