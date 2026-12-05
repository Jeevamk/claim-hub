import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { authenticate, authorize, requireOrganization } from "../../middleware/auth";
import { validate } from "../../middleware/validate";
import { objectIdParam, paginationQuery } from "../../utils/pagination";
import { listAuditLogs, type AuditQuery } from "./audit.service";

const listAuditQuery = z.object({
  ...paginationQuery,
  entityType: z.string().trim().max(50).optional(),
  entityId: objectIdParam.optional(),
  action: z.string().trim().max(100).optional(),
  actorId: objectIdParam.optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
});

const router = Router();

router.get(
  "/",
  authenticate,
  requireOrganization,
  authorize("audit:read"),
  validate({ query: listAuditQuery }),
  async (req: Request, res: Response) => {
    const { items, meta } = await listAuditLogs(req.query as unknown as AuditQuery);
    res.json({ success: true, data: items, meta });
  },
);

export default router;
