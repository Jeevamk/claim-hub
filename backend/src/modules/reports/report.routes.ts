import { Router, type Request, type Response } from "express";
import { authenticate, authorize, requireOrganization } from "../../middleware/auth";
import { validate } from "../../middleware/validate";
import * as reportService from "./report.service";
import {
  dashboardQuery,
  productReportQuery,
  volumeQuery,
  type DashboardQuery,
  type ProductReportQuery,
  type VolumeQuery,
} from "./report.validation";

export const dashboardRoutes = Router();
export const reportRoutes = Router();

dashboardRoutes.get(
  "/summary",
  authenticate,
  requireOrganization,
  authorize("dashboard:view"),
  validate({ query: dashboardQuery }),
  async (req: Request, res: Response) => {
    res.json({ success: true, data: await reportService.getDashboardSummary(req.query as unknown as DashboardQuery) });
  },
);

reportRoutes.use(authenticate, requireOrganization, authorize("report:view"));

reportRoutes.get("/volume", validate({ query: volumeQuery }), async (req: Request, res: Response) => {
  res.json({ success: true, data: await reportService.getClaimVolume(req.query as unknown as VolumeQuery) });
});

reportRoutes.get("/products", validate({ query: productReportQuery }), async (req: Request, res: Response) => {
  const query = req.query as unknown as ProductReportQuery;
  const rows = await reportService.getProductReport(query);

  if (query.format === "csv") {
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="claims-by-product-${new Date().toISOString().slice(0, 10)}.csv"`);
    res.send(reportService.toCsv(rows));
    return;
  }
  res.json({ success: true, data: rows });
});
