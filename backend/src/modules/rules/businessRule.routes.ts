import { Router, type Request, type Response } from "express";
import { authenticate, authorize, requireOrganization } from "../../middleware/auth";
import { validate } from "../../middleware/validate";
import * as ruleService from "./businessRule.service";
import {
  createRuleSchema,
  listRulesQuery,
  ruleIdParams,
  updateRuleSchema,
  type CreateRuleInput,
  type UpdateRuleInput,
} from "./businessRule.validation";

const router = Router();

router.use(authenticate, requireOrganization, authorize("rule:manage"));

router.get("/", validate({ query: listRulesQuery }), async (req: Request, res: Response) => {
  const { items, meta } = await ruleService.listRules(req.query as unknown as { page: number; limit: number; enabled?: boolean });
  res.json({ success: true, data: items, meta });
});

router.post("/", validate({ body: createRuleSchema }), async (req: Request, res: Response) => {
  res.status(201).json({ success: true, data: await ruleService.createRule(req.body as CreateRuleInput, req.auth!.userId) });
});

router.get("/:id", validate({ params: ruleIdParams }), async (req: Request, res: Response) => {
  res.json({ success: true, data: await ruleService.getRule(String(req.params.id)) });
});

router.patch("/:id", validate({ params: ruleIdParams, body: updateRuleSchema }), async (req: Request, res: Response) => {
  const rule = await ruleService.updateRule(String(req.params.id), req.body as UpdateRuleInput, req.auth!.userId);
  res.json({ success: true, data: rule });
});

router.delete("/:id", validate({ params: ruleIdParams }), async (req: Request, res: Response) => {
  await ruleService.deleteRule(String(req.params.id));
  res.status(204).end();
});

export default router;
