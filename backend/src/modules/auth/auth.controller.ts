import type { Request, Response } from "express";
import * as authService from "./auth.service";
import type { LoginInput, RegisterInput } from "./auth.validation";

export const login = async (req: Request, res: Response) => {
  res.json({ success: true, data: await authService.login(req.body as LoginInput) });
};

export const register = async (req: Request, res: Response) => {
  const result = await authService.registerCustomer(req.body as RegisterInput);
  res.status(201).json({ success: true, data: result });
};

export const me = async (req: Request, res: Response) => {
  res.json({ success: true, data: await authService.getProfile(req.auth!) });
};
