import express from "express";
import cors from "cors";
import helmet from "helmet";
import { env } from "./config/env";
import { errorHandler, notFoundHandler } from "./middleware/errorHandler";
import auditRoutes from "./modules/audit/audit.routes";
import authRoutes from "./modules/auth/auth.routes";
import claimRoutes from "./modules/claims/claim.routes";
import documentRoutes from "./modules/documents/document.routes";
import formRoutes from "./modules/forms/form.routes";
import notificationRoutes from "./modules/notifications/notification.routes";
import organizationRoutes from "./modules/organizations/organization.routes";
import policyRoutes from "./modules/policies/policy.routes";
import productRoutes from "./modules/products/product.routes";
import { dashboardRoutes, reportRoutes } from "./modules/reports/report.routes";
import businessRuleRoutes from "./modules/rules/businessRule.routes";
import userRoutes from "./modules/users/user.routes";
import workflowRoutes from "./modules/workflows/workflow.routes";

const app = express();

// Behind a reverse proxy, trust only the configured number of hops for the client IP
app.set("trust proxy", env.TRUST_PROXY);

// Security headers
app.use(helmet());

// Frontend communication. In Docker and development the web app calls /api on its own origin;
// a hosted frontend (Vercel) calls the API directly, so its address must be listed here.
app.use(
  cors({
    origin: [env.CLIENT_URL.replace(/\/+$/, ""), ...env.CORS_ORIGINS],
    credentials: true,
    // Lets a cross-origin web app read download file names (documents, CSV exports)
    exposedHeaders: ["Content-Disposition"],
  }),
);

// Request body parsing. Files go through multer, so JSON bodies stay small.
app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: true, limit: "1mb" }));

// API health check
app.get("/api/health", (_req, res) => {
  res.status(200).json({
    success: true,
    data: {
      status: "ok",
      environment: env.NODE_ENV,
      timestamp: new Date().toISOString(),
    },
  });
});

app.use("/api/auth", authRoutes);
app.use("/api/organizations", organizationRoutes);
app.use("/api/users", userRoutes);
app.use("/api/forms", formRoutes);
app.use("/api/products", productRoutes);
app.use("/api/policies", policyRoutes);
app.use("/api/workflows", workflowRoutes);
app.use("/api/business-rules", businessRuleRoutes);
app.use("/api/claims", claimRoutes);
app.use("/api/notifications", notificationRoutes);
app.use("/api/audit-logs", auditRoutes);
app.use("/api/dashboard", dashboardRoutes);
app.use("/api/reports", reportRoutes);
// Document routes span /api/claims/:id/documents and /api/documents/:id
app.use("/api", documentRoutes);

// Must be registered after all routes
app.use(notFoundHandler);
app.use(errorHandler);

export default app;
