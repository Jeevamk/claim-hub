import type { Request, Response } from "express";
import * as organizationService from "./organization.service";
import type {
  CreateOrganizationInput,
  ListOrganizationsQuery,
  UpdateOrganizationInput,
} from "./organization.validation";

type IdParams = { id: string };

export const create = async (req: Request, res: Response) => {
  const result = await organizationService.createOrganization(req.body as CreateOrganizationInput);
  res.status(201).json({ success: true, data: result });
};

export const list = async (req: Request, res: Response) => {
  const { items, meta } = await organizationService.listOrganizations(
    req.query as unknown as ListOrganizationsQuery,
  );
  res.json({ success: true, data: items, meta });
};

export const getById = async (req: Request<IdParams>, res: Response) => {
  res.json({ success: true, data: await organizationService.getOrganization(req.params.id) });
};

export const getCurrent = async (req: Request, res: Response) => {
  res.json({
    success: true,
    data: await organizationService.getOrganization(req.auth!.organizationId!),
  });
};

export const update = async (req: Request<IdParams>, res: Response) => {
  const organization = await organizationService.updateOrganization(
    req.params.id,
    req.body as UpdateOrganizationInput,
  );
  res.json({ success: true, data: organization });
};
