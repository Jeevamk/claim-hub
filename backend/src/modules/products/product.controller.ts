import type { Request, Response } from "express";
import { hasPermissions } from "../auth/permissions";
import * as productService from "./product.service";
import type { CreateProductInput, ListProductsQuery, UpdateProductInput } from "./product.validation";

type IdParams = { id: string };

const canManage = (req: Request) => hasPermissions(req.auth!.role, ["product:manage"]);

export const create = async (req: Request, res: Response) => {
  const product = await productService.createProduct(req.body as CreateProductInput, req.auth!.userId);
  res.status(201).json({ success: true, data: product });
};

export const list = async (req: Request, res: Response) => {
  const { items, meta } = await productService.listProducts(req.query as unknown as ListProductsQuery, canManage(req));
  res.json({ success: true, data: items, meta });
};

export const getById = async (req: Request<IdParams>, res: Response) => {
  res.json({ success: true, data: await productService.getProduct(req.params.id, canManage(req)) });
};

export const update = async (req: Request<IdParams>, res: Response) => {
  const product = await productService.updateProduct(req.params.id, req.body as UpdateProductInput, req.auth!.userId);
  res.json({ success: true, data: product });
};

export const getClaimForm = async (req: Request<IdParams>, res: Response) => {
  res.json({ success: true, data: await productService.getClaimForm(req.params.id, canManage(req)) });
};
