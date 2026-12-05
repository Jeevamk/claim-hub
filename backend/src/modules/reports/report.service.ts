import { Types, type PipelineStage } from "mongoose";
import { Claim } from "../claims/claim.model";
import type { DashboardQuery, ReportFilters, VolumeQuery } from "./report.validation";

/**
 * Dashboard and reports run as MongoDB aggregation pipelines, so the numbers
 * are computed where the data lives instead of loading claims into Node.
 * The tenant plugin prepends { $match: { organizationId } } to every pipeline,
 * so no report can include another organization's claims.
 */

const HOUR_MS = 3_600_000;
const PENDING = ["in_review", "info_requested"];

/**
 * Aggregations do not cast types the way find() does, so ids and dates are
 * converted here. Drafts never count: a claim exists for reporting once submitted.
 */
const matchStage = (filters: ReportFilters): PipelineStage.Match => {
  const match: Record<string, unknown> = { submittedAt: { $ne: null } };
  if (filters.from || filters.to) {
    match.submittedAt = { $ne: null, ...(filters.from && { $gte: filters.from }), ...(filters.to && { $lte: filters.to }) };
  }
  if (filters.insuranceType) match.insuranceType = filters.insuranceType;
  if (filters.status) match.status = { $in: filters.status };
  if (filters.productId) match.productId = new Types.ObjectId(filters.productId);
  return { $match: match };
};

const round = (value: number | null | undefined, digits = 1) =>
  value === null || value === undefined ? null : Math.round(value * 10 ** digits) / 10 ** digits;

const processingHours = { $divide: [{ $subtract: ["$decidedAt", "$submittedAt"] }, HOUR_MS] };

interface SummaryFacet {
  totals: Array<{ total: number; pending: number; infoRequested: number; approved: number; rejected: number; requestedAmount: number; approvedAmount: number }>;
  processing: Array<{ averageHours: number }>;
  deadlines: Array<{ approaching: number; overdue: number }>;
  approachingClaims: Array<Record<string, unknown>>;
}

/** Every dashboard figure in one round trip ($facet runs the branches over the same filtered claims). */
export const getDashboardSummary = async (query: DashboardQuery, now = new Date()) => {
  const horizon = new Date(now.getTime() + query.withinHours * HOUR_MS);

  const [result] = await Claim.aggregate<SummaryFacet>([
    matchStage(query),
    {
      $facet: {
        totals: [
          {
            $group: {
              _id: null,
              total: { $sum: 1 },
              pending: { $sum: { $cond: [{ $in: ["$status", PENDING] }, 1, 0] } },
              infoRequested: { $sum: { $cond: [{ $eq: ["$status", "info_requested"] }, 1, 0] } },
              approved: { $sum: { $cond: [{ $eq: ["$status", "approved"] }, 1, 0] } },
              rejected: { $sum: { $cond: [{ $eq: ["$status", "rejected"] }, 1, 0] } },
              requestedAmount: { $sum: { $ifNull: ["$amount", 0] } },
              approvedAmount: { $sum: { $cond: [{ $eq: ["$status", "approved"] }, { $ifNull: ["$amount", 0] }, 0] } },
            },
          },
        ],
        processing: [
          { $match: { decidedAt: { $ne: null } } },
          { $group: { _id: null, averageHours: { $avg: processingHours } } },
        ],
        deadlines: [
          { $match: { status: "in_review", dueAt: { $ne: null } } },
          {
            $group: {
              _id: null,
              approaching: { $sum: { $cond: [{ $and: [{ $gte: ["$dueAt", now] }, { $lte: ["$dueAt", horizon] }] }, 1, 0] } },
              overdue: { $sum: { $cond: [{ $lt: ["$dueAt", now] }, 1, 0] } },
            },
          },
        ],
        approachingClaims: [
          { $match: { status: "in_review", dueAt: { $ne: null, $lte: horizon } } },
          { $sort: { dueAt: 1 } },
          { $limit: 10 },
          { $project: { claimNumber: 1, dueAt: 1, priority: 1, amount: 1, currentStage: 1, overdue: { $lt: ["$dueAt", now] } } },
        ],
      },
    },
  ]);

  const totals = result.totals[0] ?? { total: 0, pending: 0, infoRequested: 0, approved: 0, rejected: 0, requestedAmount: 0, approvedAmount: 0 };
  return {
    claims: {
      total: totals.total,
      pending: totals.pending,
      infoRequested: totals.infoRequested,
      approved: totals.approved,
      rejected: totals.rejected,
    },
    amounts: { requested: totals.requestedAmount, approved: totals.approvedAmount },
    averageProcessingHours: round(result.processing[0]?.averageHours),
    deadlines: {
      withinHours: query.withinHours,
      approaching: result.deadlines[0]?.approaching ?? 0,
      overdue: result.deadlines[0]?.overdue ?? 0,
      claims: result.approachingClaims,
    },
  };
};

/** Submitted claims per day/week/month, split by current status. */
export const getClaimVolume = async (query: VolumeQuery) => {
  const rows = await Claim.aggregate<{ _id: Date; total: number; pending: number; approved: number; rejected: number }>([
    matchStage(query),
    {
      $group: {
        _id: { $dateTrunc: { date: "$submittedAt", unit: query.interval, timezone: "UTC", startOfWeek: "monday" } },
        total: { $sum: 1 },
        pending: { $sum: { $cond: [{ $in: ["$status", PENDING] }, 1, 0] } },
        approved: { $sum: { $cond: [{ $eq: ["$status", "approved"] }, 1, 0] } },
        rejected: { $sum: { $cond: [{ $eq: ["$status", "rejected"] }, 1, 0] } },
      },
    },
    { $sort: { _id: 1 } },
  ]);

  return {
    interval: query.interval,
    buckets: rows.map(({ _id, ...counts }) => ({ period: _id.toISOString().slice(0, 10), ...counts })),
  };
};

export interface ProductReportRow {
  productId: string;
  productName: string;
  productCode: string;
  insuranceType: string;
  claims: number;
  pending: number;
  approved: number;
  rejected: number;
  /** approved / decided, as a percentage; null when nothing is decided yet */
  approvalRate: number | null;
  averageProcessingHours: number | null;
  minProcessingHours: number | null;
  maxProcessingHours: number | null;
  requestedAmount: number;
  approvedAmount: number;
  averageClaimAmount: number | null;
}

/** Volume, approval rate, processing times and amounts per insurance product. */
export const getProductReport = async (filters: ReportFilters): Promise<ProductReportRow[]> => {
  const rows = await Claim.aggregate([
    matchStage(filters),
    {
      $group: {
        _id: "$productId",
        insuranceType: { $first: "$insuranceType" },
        claims: { $sum: 1 },
        pending: { $sum: { $cond: [{ $in: ["$status", PENDING] }, 1, 0] } },
        approved: { $sum: { $cond: [{ $eq: ["$status", "approved"] }, 1, 0] } },
        rejected: { $sum: { $cond: [{ $eq: ["$status", "rejected"] }, 1, 0] } },
        // $avg/$min/$max ignore nulls, so undecided claims do not distort processing times
        averageProcessingHours: { $avg: { $cond: [{ $ne: ["$decidedAt", null] }, processingHours, null] } },
        minProcessingHours: { $min: { $cond: [{ $ne: ["$decidedAt", null] }, processingHours, null] } },
        maxProcessingHours: { $max: { $cond: [{ $ne: ["$decidedAt", null] }, processingHours, null] } },
        requestedAmount: { $sum: { $ifNull: ["$amount", 0] } },
        approvedAmount: { $sum: { $cond: [{ $eq: ["$status", "approved"] }, { $ifNull: ["$amount", 0] }, 0] } },
        averageClaimAmount: { $avg: "$amount" },
      },
    },
    // Product names. The ids being joined come from claims already limited to this
    // organization, so the lookup cannot reach another organization's products.
    { $lookup: { from: "products", localField: "_id", foreignField: "_id", as: "product", pipeline: [{ $project: { name: 1, code: 1 } }] } },
    { $unwind: { path: "$product", preserveNullAndEmptyArrays: true } },
    { $sort: { claims: -1, "product.name": 1 } },
  ]);

  return rows.map((row) => {
    const decided = row.approved + row.rejected;
    return {
      productId: String(row._id),
      productName: row.product?.name ?? "Unknown product",
      productCode: row.product?.code ?? "",
      insuranceType: row.insuranceType,
      claims: row.claims,
      pending: row.pending,
      approved: row.approved,
      rejected: row.rejected,
      approvalRate: decided ? round((row.approved / decided) * 100) : null,
      averageProcessingHours: round(row.averageProcessingHours),
      minProcessingHours: round(row.minProcessingHours),
      maxProcessingHours: round(row.maxProcessingHours),
      requestedAmount: row.requestedAmount,
      approvedAmount: row.approvedAmount,
      averageClaimAmount: round(row.averageClaimAmount, 2),
    };
  });
};

const CSV_COLUMNS: Array<keyof ProductReportRow> = [
  "productCode",
  "productName",
  "insuranceType",
  "claims",
  "pending",
  "approved",
  "rejected",
  "approvalRate",
  "averageProcessingHours",
  "minProcessingHours",
  "maxProcessingHours",
  "requestedAmount",
  "approvedAmount",
  "averageClaimAmount",
];

/** RFC 4180 CSV. Cells starting with = + - @ are prefixed so spreadsheets never run them as formulas. */
export const toCsv = (rows: ProductReportRow[]) => {
  const cell = (value: unknown) => {
    let text = value === null || value === undefined ? "" : String(value);
    if (/^[=+\-@\t\r]/.test(text) && typeof value === "string") text = `'${text}`;
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  return [CSV_COLUMNS.join(","), ...rows.map((row) => CSV_COLUMNS.map((column) => cell(row[column])).join(","))].join("\r\n");
};
