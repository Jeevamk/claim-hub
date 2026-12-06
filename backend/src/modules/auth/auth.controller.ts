import type { Request, Response } from "express";
import * as authService from "./auth.service";
import * as passwordResetService from "./passwordReset.service";
import type { ForgotPasswordInput, LoginInput, RegisterInput, ResetPasswordInput } from "./auth.validation";

export const login = async (req: Request, res: Response) => {
  res.json({ success: true, data: await authService.login(req.body as LoginInput) });
};

export const register = async (req: Request, res: Response) => {
  const result = await authService.registerCustomer(req.body as RegisterInput);
  res.status(201).json({ success: true, data: result });
};

export const forgotPassword = (req: Request, res: Response) => {
  // Work happens after the reply, so the answer and its timing are the same whether or not
  // the email has an account (looking it up and sending mail would otherwise take longer).
  passwordResetService.requestPasswordReset(req.body as ForgotPasswordInput).catch((error: unknown) => {
    console.error("[auth] Password reset request failed:", error);
  });
  res.status(202).json({
    success: true,
    data: { message: "If an account exists for this email, we've sent a link to reset the password." },
  });
};

export const resetPassword = async (req: Request, res: Response) => {
  await passwordResetService.resetPassword(req.body as ResetPasswordInput);
  res.json({ success: true, data: { message: "Your password has been changed. You can sign in now." } });
};

export const me =async (req: Request, res: Response) => {
  res.json({ success: true, data: await authService.getProfile(req.auth!) });
};
