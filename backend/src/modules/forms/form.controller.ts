import type { Request, Response } from "express";
import * as formService from "./form.service";
import type { CreateFormInput, ListFormsQuery, PublishInput, SaveDraftInput, UpdateFormInput } from "./form.validation";

type IdParams = { id: string };
type VersionParams = { id: string; version: number };

export const create = async (req: Request, res: Response) => {
  const result = await formService.createForm(req.body as CreateFormInput, req.auth!.userId);
  res.status(201).json({ success: true, data: result });
};

export const list = async (req: Request, res: Response) => {
  const { items, meta } = await formService.listForms(req.query as unknown as ListFormsQuery);
  res.json({ success: true, data: items, meta });
};

export const getById = async (req: Request<IdParams>, res: Response) => {
  res.json({ success: true, data: await formService.getForm(req.params.id) });
};

export const update = async (req: Request<IdParams>, res: Response) => {
  res.json({ success: true, data: await formService.updateForm(req.params.id, req.body as UpdateFormInput) });
};

export const saveDraft = async (req: Request<IdParams>, res: Response) => {
  const result = await formService.saveDraft(req.params.id, req.body as SaveDraftInput, req.auth!.userId);
  res.json({ success: true, data: result });
};

export const publish = async (req: Request<IdParams>, res: Response) => {
  const version = await formService.publishForm(req.params.id, req.body as PublishInput, req.auth!.userId);
  res.status(201).json({ success: true, data: version });
};

export const listVersions = async (req: Request<IdParams>, res: Response) => {
  res.json({ success: true, data: await formService.listVersions(req.params.id) });
};

export const getVersion = async (req: Request, res: Response) => {
  const { id, version } = req.params as unknown as VersionParams;
  res.json({ success: true, data: await formService.getVersion(id, version) });
};
