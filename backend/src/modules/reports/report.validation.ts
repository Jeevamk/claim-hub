import { z } from "zod";
import { INSURANCE_TYPES } from "@claimhub/shared";
import { objectIdParam } from "../../utils/pagination";

const SUBMITTED_STATUSES = ["in_review", "info_requested", "approved", "rejected"] as const;

const statusList = z
  .string()
  .transform((value) => value.split(",").map((s) => s.trim()).filter(Boolean))
  .pipe(z.array(z.enum(SUBMITTED_STATUSES)).min(1));

/** Filters shared by the dashboard and every report. Dates filter on submission time. */
export const reportFilters = {
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  insuranceType: z.enum(INSURANCE_TYPES).optional(),
  status: statusList.optional(),
  productId: objectIdParam.optional(),
};

export const dashboardQuery = z
  .object({
    ...reportFilters,
    /** "Approaching deadline" = SLA due within this many hours */
    withinHours: z.coerce.number().int().min(1).max(24 * 30).default(24),
  })
  .refine((q) => !q.from || !q.to || q.from <= q.to, { message: "from must be before to", path: ["from"] });

export const volumeQuery = z
  .object({
    ...reportFilters,
    interval: z.enum(["day", "week", "month"]).default("day"),
  })
  .refine((q) => !q.from || !q.to || q.from <= q.to, { message: "from must be before to", path: ["from"] });

export const productReportQuery = z
  .object({
    ...reportFilters,
    format: z.enum(["json", "csv"]).default("json"),
  })
  .refine((q) => !q.from || !q.to || q.from <= q.to, { message: "from must be before to", path: ["from"] });

export type ReportFilters = {
  from?: Date;
  to?: Date;
  insuranceType?: (typeof INSURANCE_TYPES)[number];
  status?: Array<(typeof SUBMITTED_STATUSES)[number]>;
  productId?: string;
};
export type DashboardQuery = z.infer<typeof dashboardQuery>;
export type VolumeQuery = z.infer<typeof volumeQuery>;
export type ProductReportQuery = z.infer<typeof productReportQuery>;
