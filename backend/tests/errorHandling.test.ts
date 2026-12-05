import { describe, expect, it } from "vitest";
import express from "express";
import mongoose, { Schema } from "mongoose";
import request from "supertest";
import { z } from "zod";
import { errorHandler } from "../src/middleware/errorHandler";
import { validate } from "../src/middleware/validate";
import { AppError } from "../src/utils/AppError";

const Widget = mongoose.model(
  "TestWidget",
  new Schema({
    sku: { type: String, required: true, unique: true },
    qty: { type: Number, min: 0 },
  }),
);

/** A throwaway app exercising the shared middleware in isolation. */
const buildApp = () => {
  const app = express();
  app.use(express.json());

  app.post(
    "/validated/:id",
    validate({
      params: z.object({ id: z.string().regex(/^\d+$/).transform(Number) }),
      query: z.object({ page: z.coerce.number().int().min(1).default(1) }),
      body: z.object({ name: z.string().min(2), amount: z.number().positive() }),
    }),
    (req, res) => {
      res.json({ params: req.params, query: req.query, body: req.body });
    },
  );

  app.get("/app-error", () => {
    throw AppError.forbidden();
  });

  // Express 5 forwards rejected promises to the error handler (no asyncHandler wrapper needed)
  app.get("/async-crash", async () => {
    throw new Error("database password is hunter2");
  });

  app.get("/cast-error", async () => {
    await Widget.findById("not-an-object-id");
  });

  app.post("/widgets", async (req, res) => {
    res.status(201).json(await Widget.create(req.body));
  });

  app.use(errorHandler);
  return app;
};

describe("validate middleware", () => {
  const app = buildApp();

  it("passes parsed, coerced and defaulted values to the handler", async () => {
    const res = await request(app)
      .post("/validated/42")
      .send({ name: "Alice", amount: 100, extra: "stripped" });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      params: { id: 42 },
      query: { page: 1 },
      body: { name: "Alice", amount: 100 },
    });
  });

  it("returns every validation issue with its field path", async () => {
    const res = await request(app).post("/validated/42?page=0").send({ name: "A", amount: -5 });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
    const paths = res.body.error.details.map((d: { path: string }) => d.path);
    expect(paths).toEqual(expect.arrayContaining(["name", "amount"]));
  });

  it("validates query and params too", async () => {
    const res = await request(app).post("/validated/abc").send({ name: "Alice", amount: 1 });

    expect(res.status).toBe(400);
    expect(res.body.error.details[0].path).toBe("id");
  });
});

describe("error handler", () => {
  const app = buildApp();

  it("maps AppError to its status and code", async () => {
    const res = await request(app).get("/app-error");

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("FORBIDDEN");
  });

  it("hides internal error details behind a generic 500", async () => {
    const res = await request(app).get("/async-crash");

    expect(res.status).toBe(500);
    expect(res.body.error).toEqual({ code: "INTERNAL_ERROR", message: "Something went wrong" });
    expect(JSON.stringify(res.body)).not.toContain("hunter2");
  });

  it("maps invalid ObjectIds to 400", async () => {
    const res = await request(app).get("/cast-error");

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("INVALID_ID");
  });

  it("maps mongoose validation errors to 400", async () => {
    const res = await request(app).post("/widgets").send({ sku: "A1", qty: -1 });

    expect(res.status).toBe(400);
    expect(res.body.error.details[0].path).toBe("qty");
  });

  it("maps unique index violations to 409", async () => {
    await Widget.init(); // make sure the unique index exists
    await request(app).post("/widgets").send({ sku: "DUP" }).expect(201);
    const res = await request(app).post("/widgets").send({ sku: "DUP" });

    expect(res.status).toBe(409);
    expect(res.body.error).toMatchObject({ code: "DUPLICATE", details: { fields: ["sku"] } });
  });
});
