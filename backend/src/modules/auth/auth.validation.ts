import { z } from "zod";

// bcrypt only uses the first 72 bytes of a password, so longer ones are rejected
export const passwordSchema = z.string().min(8, "Password must be at least 8 characters").max(72);
export const emailSchema = z.string().trim().toLowerCase().pipe(z.email().max(254));
export const nameSchema = z.string().trim().min(2).max(120);

export const loginSchema = z.object({
  email: emailSchema,
  // No length rules on login: just check it against the stored hash
  password: z.string().min(1).max(200),
});

/** Customers sign up with a specific insurer, identified by its public slug. */
export const registerSchema = z.object({
  organizationSlug: z.string().trim().toLowerCase().min(1).max(60),
  name: nameSchema,
  email: emailSchema,
  password: passwordSchema,
});

export const forgotPasswordSchema = z.object({ email: emailSchema });

export const resetPasswordSchema = z.object({
  // 32 random bytes in base64url = 43 characters
  token: z.string().trim().min(20).max(200),
  password: passwordSchema,
});

export type LoginInput = z.infer<typeof loginSchema>;
export type RegisterInput = z.infer<typeof registerSchema>;
export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;
