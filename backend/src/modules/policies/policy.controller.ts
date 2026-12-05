import type { Request, Response } from "express";
import { hasPermissions } from "../auth/permissions";
import * as policyService from "./policy.service";
import type { CreatePolicyInput, ListPoliciesQuery, UpdatePolicyInput } from "./policy.validation";

type IdParams = { id: string };

const viewer = (req: Request): policyService.PolicyViewer => ({
  userId: req.auth!.userId,
  canReadAll: hasPermissions(req.auth!.role, ["policy:read"]),
});

export const create = async (req: Request, res: Response) => {
  const policy = await policyService.createPolicy(req.body as CreatePolicyInput, req.auth!.userId);
  res.status(201).json({ success: true, data: policy });
};

export const list = async (req: Request, res: Response) => {
  const { items, meta } = await policyService.listPolicies(req.query as unknown as ListPoliciesQuery, viewer(req));
  res.json({ success: true, data: items, meta });
};

export const getById = async (req: Request<IdParams>, res: Response) => {
  res.json({ success: true, data: await policyService.getPolicy(req.params.id, viewer(req)) });
};

export const update = async (req: Request<IdParams>, res: Response) => {
  res.json({ success: true, data: await policyService.updatePolicy(req.params.id, req.body as UpdatePolicyInput) });
};
