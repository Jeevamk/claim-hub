import { describe, expect, it } from "vitest";
import { Types } from "mongoose";
import { runInOrganization } from "../src/context/requestContext";
import { Claim } from "../src/modules/claims/claim.model";
import { toCsv, type ProductReportRow } from "../src/modules/reports/report.service";
import { as, createProduct, createTwoOrganizations } from "./helpers";

const HOUR = 3_600_000;
const now = Date.now();
const at = (hoursFromNow: number) => new Date(now + hoursFromNow * HOUR);

type Seed = {
  product: { _id: Types.ObjectId; insuranceType: string };
  status: "draft" | "in_review" | "info_requested" | "approved" | "rejected";
  amount: number;
  submittedHoursAgo?: number;
  processingHours?: number;
  dueInHours?: number;
};

/** Inserts claims directly so every report number below is known in advance. */
const seed = (organizationId: Types.ObjectId, customerId: Types.ObjectId, claims: Seed[]) =>
  runInOrganization(String(organizationId), () =>
    Claim.insertMany(
      claims.map((c, i) => {
        const submittedAt = c.status === "draft" ? null : at(-(c.submittedHoursAgo ?? 48));
        const decided = c.status === "approved" || c.status === "rejected";
        return {
          claimNumber: c.status === "draft" ? null : `CLM-T-${i}`,
          customerId,
          policyId: new Types.ObjectId(),
          productId: c.product._id,
          insuranceType: c.product.insuranceType,
          formId: new Types.ObjectId(),
          formVersionId: new Types.ObjectId(),
          formVersion: 1,
          currency: "USD",
          status: c.status,
          amount: c.amount,
          submittedAt,
          decidedAt: decided && submittedAt ? new Date(submittedAt.getTime() + (c.processingHours ?? 10) * HOUR) : null,
          dueAt: c.dueInHours === undefined ? null : at(c.dueInHours),
          currentStage: c.status === "in_review" ? { key: "triage", name: "Officer review" } : null,
        };
      }),
    ),
  );

const setup = async () => {
  const orgs = await createTwoOrganizations();
  const vehicle = await createProduct(orgs.a.org_admin, { name: "Road Cover", code: "VEH-1", insuranceType: "vehicle" });
  const travel = await createProduct(orgs.a.org_admin, { name: "Trip Safe", code: "TRV-1", insuranceType: "travel" });
  const foreign = await createProduct(orgs.b.org_admin, { name: "Other Org", code: "OTH-1", insuranceType: "vehicle" });

  await seed(orgs.orgA._id, orgs.a.customer._id, [
    { product: vehicle, status: "approved", amount: 1000, processingHours: 10 },
    { product: vehicle, status: "approved", amount: 3000, processingHours: 30 },
    { product: vehicle, status: "rejected", amount: 5000, processingHours: 20 },
    { product: vehicle, status: "in_review", amount: 2000, dueInHours: 5 }, // approaching
    { product: travel, status: "in_review", amount: 400, dueInHours: -3 }, // overdue
    { product: travel, status: "info_requested", amount: 600 },
    { product: travel, status: "in_review", amount: 800, dueInHours: 72, submittedHoursAgo: 24 * 40 }, // not approaching
    { product: travel, status: "draft", amount: 99999 }, // drafts never count
  ]);
  await seed(orgs.orgB._id, orgs.b.customer._id, [{ product: foreign, status: "approved", amount: 777777 }]);
  return { ...orgs, vehicle, travel };
};

describe("dashboard summary", () => {
  it("returns every headline figure for the organization only", async () => {
    const { a } = await setup();

    const res = await as(a.org_admin).get("/api/dashboard/summary");

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      claims: { total: 7, pending: 4, infoRequested: 1, approved: 2, rejected: 1 },
      amounts: { requested: 12800, approved: 4000 },
      averageProcessingHours: 20,
      deadlines: { withinHours: 24, approaching: 1, overdue: 1 },
    });
    // Most urgent first: the overdue claim, then the one due in 5 hours
    expect(res.body.data.deadlines.claims.map((c: { amount: number; overdue: boolean }) => [c.amount, c.overdue])).toEqual([
      [400, true],
      [2000, false],
    ]);
  });

  it("filters by insurance type, status and date", async () => {
    const { a } = await setup();
    const admin = as(a.org_admin);

    const travel = await admin.get("/api/dashboard/summary?insuranceType=travel");
    const decided = await admin.get("/api/dashboard/summary?status=approved,rejected");
    const lastMonth = await admin.get(`/api/dashboard/summary?from=${at(-24 * 30).toISOString()}`);

    expect(travel.body.data.claims).toMatchObject({ total: 3, approved: 0 });
    expect(decided.body.data.claims.total).toBe(3);
    expect(lastMonth.body.data.claims.total).toBe(6); // the 40-day-old claim drops out
  });

  it("widens the deadline window on request and validates filters", async () => {
    const { a } = await setup();

    const week = await as(a.org_admin).get("/api/dashboard/summary?withinHours=168");
    const bad = await as(a.org_admin).get("/api/dashboard/summary?status=draft");

    expect(week.body.data.deadlines.approaching).toBe(2);
    expect(bad.status).toBe(400);
  });

  it("is available to staff but not customers", async () => {
    const { a } = await setup();

    expect((await as(a.reviewer).get("/api/dashboard/summary")).status).toBe(200);
    expect((await as(a.customer).get("/api/dashboard/summary")).status).toBe(403);
  });
});

describe("reports", () => {
  it("reports claim volume per month split by status", async () => {
    const { a } = await setup();

    const res = await as(a.org_admin).get("/api/reports/volume?interval=month");

    const totals = res.body.data.buckets.reduce((sum: number, b: { total: number }) => sum + b.total, 0);
    expect(res.body.data.interval).toBe("month");
    expect(totals).toBe(7);
    expect(res.body.data.buckets[0].period).toMatch(/^\d{4}-\d{2}-01$/);
  });

  it("reports approval rates, processing times and amounts per product", async () => {
    const { a } = await setup();

    const res = await as(a.org_admin).get("/api/reports/products");

    expect(res.body.data).toEqual([
      expect.objectContaining({
        productName: "Road Cover",
        claims: 4,
        approved: 2,
        rejected: 1,
        pending: 1,
        approvalRate: 66.7,
        averageProcessingHours: 20,
        minProcessingHours: 10,
        maxProcessingHours: 30,
        requestedAmount: 11000,
        approvedAmount: 4000,
        averageClaimAmount: 2750,
      }),
      expect.objectContaining({
        productName: "Trip Safe",
        claims: 3,
        approvalRate: null,
        averageProcessingHours: null,
        requestedAmount: 1800,
      }),
    ]);
  });

  it("exports the product report as CSV", async () => {
    const { a } = await setup();

    const res = await as(a.org_admin).get("/api/reports/products?format=csv");

    expect(res.headers["content-type"]).toContain("text/csv");
    expect(res.headers["content-disposition"]).toMatch(/attachment; filename="claims-by-product-/);
    const [header, first] = res.text.split("\r\n");
    expect(header.split(",")[0]).toBe("productCode");
    expect(first.startsWith("VEH-1,Road Cover,vehicle,4,1,2,1,66.7")).toBe(true);
  });

  it("is limited to roles with report access", async () => {
    const { a } = await setup();

    expect((await as(a.claims_officer).get("/api/reports/products")).status).toBe(200);
    expect((await as(a.reviewer).get("/api/reports/products")).status).toBe(403);
    expect((await as(a.customer).get("/api/reports/volume")).status).toBe(403);
  });
});

describe("toCsv", () => {
  it("quotes special characters and neutralises spreadsheet formulas", () => {
    const row = { productCode: "=HYPERLINK(evil)", productName: 'Cover, "Plus"', claims: 1 } as unknown as ProductReportRow;
    const [, line] = toCsv([row]).split("\r\n");
    expect(line.startsWith(`'=HYPERLINK(evil),"Cover, ""Plus"""`)).toBe(true);
  });
});
