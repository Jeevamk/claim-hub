import dotenv from "dotenv";
import { z } from "zod";

// Tests provide their own environment; never let a developer's .env leak into them.
if (process.env.NODE_ENV !== "test") {
  dotenv.config({ quiet: true });
}

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(5000),
  MONGODB_URI: z.string().min(1, "MONGODB_URI is required"),
  JWT_SECRET: z.string().min(32, "JWT_SECRET must be at least 32 characters"),
  JWT_EXPIRES_IN: z.string().min(1).default("1d"),
  // bcrypt work factor. Tests lower it to keep the suite fast.
  BCRYPT_ROUNDS: z.coerce.number().int().min(4).max(15).default(12),
  // Where uploaded claim documents are stored (local disk driver)
  UPLOAD_DIR: z.string().min(1).default("uploads"),
  MAX_UPLOAD_MB: z.coerce.number().positive().max(50).default(10),
  // The web app's public address: allowed by CORS and used in emailed links
  CLIENT_URL: z.url().default("http://localhost:5173"),
  // More web addresses allowed to call the API, comma-separated (e.g. the *.vercel.app address next to a custom domain)
  CORS_ORIGINS: z
    .string()
    .optional()
    .transform((value) => (value ?? "").split(",").map((origin) => origin.trim().replace(/\/+$/, "")).filter(Boolean))
    .pipe(z.array(z.url())),
  // Number of reverse proxies in front of the API (nginx in Docker = 1). Lets Express
  // read the real client IP, so rate limits apply per user and not per proxy.
  TRUST_PROXY: z.coerce.number().int().min(0).max(5).default(0),
  // Outgoing email (password reset links). Without SMTP_HOST, emails are written to the server log instead.
  // Docker points this at Mailpit, a local inbox at http://localhost:8025.
  SMTP_HOST: z.string().trim().optional(),
  SMTP_PORT: z.coerce.number().int().positive().default(587),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  MAIL_FROM: z.string().min(3).default("ClaimHub <no-reply@claimhub.local>"),
  // How long a password reset link works
  RESET_TOKEN_TTL_MINUTES: z.coerce.number().int().min(5).max(24 * 60).default(30),
});

export type Env = z.infer<typeof envSchema>;

/**
 * Validates raw environment variables. Fails fast with every problem listed,
 * so a misconfigured deployment crashes at boot instead of at the first request.
 */
export const parseEnv = (source: NodeJS.ProcessEnv): Env => {
  // An empty variable (e.g. SMTP_PORT= in a hosting dashboard) means "not set", so its default applies
  const result = envSchema.safeParse(Object.fromEntries(Object.entries(source).filter(([, value]) => value !== "")));

  if (!result.success) {
    const problems = result.error.issues
      .map((issue) => `  - ${issue.path.join(".")}: ${issue.message}`)
      .join("\n");
    throw new Error(`Invalid environment configuration:\n${problems}`);
  }

  return result.data;
};

export const env = parseEnv(process.env);
