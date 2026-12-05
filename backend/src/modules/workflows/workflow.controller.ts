import type { Request, Response } from "express";
import * as workflowService from "./workflow.service";
import type {
  CreateWorkflowInput,
  ListWorkflowsQuery,
  PublishWorkflowInput,
  SaveWorkflowDraftInput,
  SimulateInput,
  UpdateWorkflowInput,
} from "./workflow.validation";

type IdParams = { id: string };
type VersionParams = { id: string; version: number };

export const create = async (req: Request, res: Response) => {
  const result = await workflowService.createWorkflow(req.body as CreateWorkflowInput, req.auth!.userId);
  res.status(201).json({ success: true, data: result });
};

export const list = async (req: Request, res: Response) => {
  const { items, meta } = await workflowService.listWorkflows(req.query as unknown as ListWorkflowsQuery);
  res.json({ success: true, data: items, meta });
};

export const getById = async (req: Request<IdParams>, res: Response) => {
  res.json({ success: true, data: await workflowService.getWorkflow(req.params.id) });
};

export const update = async (req: Request<IdParams>, res: Response) => {
  res.json({ success: true, data: await workflowService.updateWorkflow(req.params.id, req.body as UpdateWorkflowInput) });
};

export const saveDraft = async (req: Request<IdParams>, res: Response) => {
  const result = await workflowService.saveDraft(req.params.id, req.body as SaveWorkflowDraftInput, req.auth!.userId);
  res.json({ success: true, data: result });
};

export const publish = async (req: Request<IdParams>, res: Response) => {
  const version = await workflowService.publishWorkflow(req.params.id, req.body as PublishWorkflowInput, req.auth!.userId);
  res.status(201).json({ success: true, data: version });
};

export const simulate = async (req: Request<IdParams>, res: Response) => {
  res.json({ success: true, data: await workflowService.simulateDraft(req.params.id, req.body as SimulateInput) });
};

export const listVersions = async (req: Request<IdParams>, res: Response) => {
  res.json({ success: true, data: await workflowService.listVersions(req.params.id) });
};

export const getVersion = async (req: Request, res: Response) => {
  const { id, version } = req.params as unknown as VersionParams;
  res.json({ success: true, data: await workflowService.getVersion(id, version) });
};
