import express from "express";
import cors from "cors";
import helmet from "helmet";
import { env } from "./config/env";
import { errorHandler, notFoundHandler } from "./middleware/errorHandler";
import authRoutes from "./modules/auth/auth.routes";
import claimRoutes from "./modules/claims/claim.routes";
import formRoutes from "./modules/forms/form.routes";
import organizationRoutes from "./modules/organizations/organization.routes";
import policyRoutes from "./modules/policies/policy.routes";
import productRoutes from "./modules/products/product.routes";
import userRoutes from "./modules/users/user.routes";
import workflowRoutes from "./modules/workflows/workflow.routes";

const app = express();

// Security headers
app.use(helmet());

// Frontend communication
app.use(
  cors({
    origin: env.CLIENT_URL,
    credentials: true,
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
app.use("/api/claims", claimRoutes);

// Must be registered after all routes
app.use(notFoundHandler);
app.use(errorHandler);

export default app;
