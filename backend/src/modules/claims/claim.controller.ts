import type { Request, Response } from "express";
import { AppError } from "../../utils/AppError";
import { hasPermissions } from "../auth/permissions";
import { applyClaimAction, assignClaim, listAssignees } from "./claim.actions";
import type { ClaimActor } from "./claim.helpers";
import * as claimService from "./claim.service";
import type { ClaimActionInput, CreateClaimInput, ListClaimsQuery, RespondInput } from "./claim.validation";

type IdParams = { id: string };

const actorOf = (req: Request): ClaimActor => ({
  userId: req.auth!.userId,
  role: req.auth!.role,
  canReadAll: hasPermissions(req.auth!.role, ["claim:read_all"]),
});

export const create = async (req: Request, res: Response) => {
  const claim = await claimService.createDraft((req.body as CreateClaimInput).policyId, actorOf(req));
  res.status(201).json({ success: true, data: claim });
};

export const list = async (req: Request, res: Response) => {
  const { items, meta } = await claimService.listClaims(req.query as unknown as ListClaimsQuery, actorOf(req));
  res.json({ success: true, data: items, meta });
};

export const getById = async (req: Request<IdParams>, res: Response) => {
  res.json({ success: true, data: await claimService.getClaimDetail(req.params.id, actorOf(req)) });
};

export const updateAnswers = async (req: Request<IdParams>, res: Response) => {
  const claim = await claimService.updateAnswers(req.params.id, req.body.answers, actorOf(req));
  res.json({ success: true, data: claim });
};

export const submit = async (req: Request<IdParams>, res: Response) => {
  res.json({ success: true, data: await claimService.submitClaim(req.params.id, actorOf(req)) });
};

export const remove = async (req: Request<IdParams>, res: Response) => {
  await claimService.deleteDraft(req.params.id, actorOf(req));
  res.status(204).end();
};

/**
 * Staff actions. Deciding needs claim:decide; requesting information or
 * escalating needs claim:review or claim:decide. On top of that the workflow
 * engine checks the stage's assigned roles, four-eyes and approval conditions.
 */
export const act = async (req: Request<IdParams>, res: Response) => {
  const action = req.body as ClaimActionInput;
  const role = req.auth!.role;
  const decides = action.type === "approve" || action.type === "reject";
  const allowed = decides
    ? hasPermissions(role, ["claim:decide"])
    : hasPermissions(role, ["claim:review"]) || hasPermissions(role, ["claim:decide"]);
  if (!allowed) throw AppError.forbidden();

  res.json({ success: true, data: await applyClaimAction(req.params.id, action, actorOf(req)) });
};

export const respond = async (req: Request<IdParams>, res: Response) => {
  const claim = await claimService.respondToInfoRequest(req.params.id, req.body as RespondInput, actorOf(req));
  res.json({ success: true, data: claim });
};

export const assign = async (req: Request<IdParams>, res: Response) => {
  res.json({ success: true, data: await assignClaim(req.params.id, req.body.userId, actorOf(req)) });
};

export const assignees = async (req: Request<IdParams>, res: Response) => {
  res.json({ success: true, data: await listAssignees(req.params.id) });
};
