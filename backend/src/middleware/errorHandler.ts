import type { ErrorRequestHandler, RequestHandler } from "express";
import mongoose from "mongoose";
import multer from "multer";
import { ZodError } from "zod";
import { env } from "../config/env";
import { AppError } from "../utils/AppError";

export interface FieldIssue {
  path: string;
  message: string;
}

export const zodIssues = (error: ZodError): FieldIssue[] =>
  error.issues.map((issue) => ({
    path: issue.path.map(String).join("."),
    message: issue.message,
  }));

/** Turns any thrown value into an AppError with a safe, consistent shape. */
const normalizeError = (err: unknown): AppError => {
  if (err instanceof AppError) return err;

  if (err instanceof ZodError) {
    return new AppError(400, "VALIDATION_ERROR", "Request validation failed", zodIssues(err));
  }

  if (err instanceof mongoose.Error.ValidationError) {
    const details = Object.values(err.errors).map((e) => ({ path: e.path, message: e.message }));
    return new AppError(400, "VALIDATION_ERROR", "Data validation failed", details);
  }

  // File upload limits (multer)
  if (err instanceof multer.MulterError) {
    return err.code === "LIMIT_FILE_SIZE"
      ? new AppError(413, "FILE_TOO_LARGE", "The file is larger than the upload limit")
      : new AppError(400, "INVALID_UPLOAD", `Upload rejected: ${err.message}`);
  }

  // Optimistic concurrency: someone else saved the document since it was loaded
  if (err instanceof mongoose.Error.VersionError) {
    return new AppError(409, "CONCURRENT_UPDATE", "This record was changed by someone else. Reload and try again.");
  }

  if (err instanceof mongoose.Error.CastError) {
    return new AppError(400, "INVALID_ID", `Invalid value for ${err.path}`);
  }

  // Unique index violation
  if (typeof err === "object" && err !== null && (err as { code?: unknown }).code === 11000) {
    const keyValue = (err as { keyValue?: Record<string, unknown> }).keyValue ?? {};
    return new AppError(409, "DUPLICATE", "A record with the same value already exists", {
      fields: Object.keys(keyValue),
    });
  }

  // Errors raised by express.json() / express.urlencoded() (body-parser)
  if (typeof err === "object" && err !== null && "type" in err) {
    const type = (err as { type?: unknown }).type;
    if (type === "entity.parse.failed") {
      return new AppError(400, "MALFORMED_JSON", "Request body is not valid JSON");
    }
    if (type === "entity.too.large") {
      return new AppError(413, "PAYLOAD_TOO_LARGE", "Request body is too large");
    }
  }

  return new AppError(500, "INTERNAL_ERROR", "Something went wrong");
};

export const notFoundHandler: RequestHandler = (req, _res, next) => {
  next(AppError.notFound(`Route ${req.method} ${req.originalUrl} not found`));
};

export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  const appError = normalizeError(err);

  if (appError.statusCode >= 500 && env.NODE_ENV !== "test") {
    console.error(`[${req.method} ${req.originalUrl}]`, err);
  }

  res.status(appError.statusCode).json({
    success: false,
    error: {
      code: appError.code,
      message: appError.message,
      ...(appError.details !== undefined && { details: appError.details }),
    },
  });
};
