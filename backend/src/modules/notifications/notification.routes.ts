import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { authenticate, requireOrganization } from "../../middleware/auth";
import { validate } from "../../middleware/validate";
import { objectIdParam, paginationQuery } from "../../utils/pagination";
import { listNotifications, markAllRead, markRead } from "./notification.service";

const listQuery = z.object({
  ...paginationQuery,
  unread: z
    .enum(["true", "false"])
    .transform((value) => value === "true")
    .optional(),
});

const router = Router();

// Every user reads only their own notifications
router.use(authenticate, requireOrganization);

router.get("/", validate({ query: listQuery }), async (req: Request, res: Response) => {
  const { items, meta } = await listNotifications(req.auth!.userId, req.query as unknown as z.infer<typeof listQuery>);
  res.json({ success: true, data: items, meta });
});

router.post("/read-all", async (req: Request, res: Response) => {
  res.json({ success: true, data: await markAllRead(req.auth!.userId) });
});

router.patch("/:id/read", validate({ params: z.object({ id: objectIdParam }) }), async (req: Request, res: Response) => {
  res.json({ success: true, data: await markRead(req.auth!.userId, String(req.params.id)) });
});

export default router;
