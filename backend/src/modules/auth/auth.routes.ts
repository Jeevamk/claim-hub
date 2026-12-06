import { Router } from "express";
import rateLimit from "express-rate-limit";
import { env } from "../../config/env";
import { authenticate } from "../../middleware/auth";
import { validate } from "../../middleware/validate";
import { AppError } from "../../utils/AppError";
import * as controller from "./auth.controller";
import { forgotPasswordSchema, loginSchema, registerSchema, resetPasswordSchema } from "./auth.validation";

// Slows down password guessing. Disabled in tests so suites can log in freely.
const credentialsLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  skip: () => env.NODE_ENV === "test",
  handler: (_req, _res, next) => {
    next(new AppError(429, "TOO_MANY_REQUESTS", "Too many attempts, please try again later"));
  },
});

// Reset emails are tighter still: stops anyone flooding a person's inbox from one machine
const resetEmailLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  skip: () => env.NODE_ENV === "test",
  handler: (_req, _res, next) => {
    next(new AppError(429, "TOO_MANY_REQUESTS", "Too many attempts, please try again later"));
  },
});

const router = Router();

router.post("/login", credentialsLimiter, validate({ body: loginSchema }), controller.login);
router.post("/register", credentialsLimiter, validate({ body: registerSchema }), controller.register);
router.post("/forgot-password", resetEmailLimiter, validate({ body: forgotPasswordSchema }), controller.forgotPassword);
router.post("/reset-password", credentialsLimiter, validate({ body: resetPasswordSchema }), controller.resetPassword);
router.get("/me", authenticate, controller.me);

export default router;
