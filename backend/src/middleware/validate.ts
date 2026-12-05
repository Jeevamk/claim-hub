import type { RequestHandler } from "express";
import type { ZodType } from "zod";

interface RequestSchemas {
  body?: ZodType;
  query?: ZodType;
  params?: ZodType;
}

/**
 * Validates and coerces request input with Zod. Handlers downstream receive
 * the parsed (typed, defaulted, stripped) values instead of raw input.
 * A ZodError is passed to the central error handler, which returns a 400.
 */
export const validate =
  (schemas: RequestSchemas): RequestHandler =>
  (req, _res, next) => {
    if (schemas.body) req.body = schemas.body.parse(req.body);

    // Express 5 exposes req.query / req.params as getters, so redefine them.
    if (schemas.query) {
      Object.defineProperty(req, "query", { value: schemas.query.parse(req.query), writable: true });
    }
    if (schemas.params) {
      Object.defineProperty(req, "params", { value: schemas.params.parse(req.params), writable: true });
    }

    next();
  };
