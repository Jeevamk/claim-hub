import { describe, expect, it } from "vitest";
import request from "supertest";
import app from "../src/app";

describe("app", () => {
  it("GET /api/health returns ok", async () => {
    const res = await request(app).get("/api/health");

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ success: true, data: { status: "ok", environment: "test" } });
  });

  it("returns a 404 envelope for unknown routes", async () => {
    const res = await request(app).get("/api/does-not-exist");

    expect(res.status).toBe(404);
    expect(res.body).toEqual({
      success: false,
      error: { code: "NOT_FOUND", message: "Route GET /api/does-not-exist not found" },
    });
  });

  it("rejects malformed JSON with 400", async () => {
    const res = await request(app)
      .post("/api/claims")
      .set("Content-Type", "application/json")
      .send('{"broken": ');

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("MALFORMED_JSON");
  });

  it("rejects JSON bodies over 1mb with 413", async () => {
    const res = await request(app)
      .post("/api/claims")
      .set("Content-Type", "application/json")
      .send(JSON.stringify({ blob: "x".repeat(1024 * 1024 + 1) }));

    expect(res.status).toBe(413);
    expect(res.body.error.code).toBe("PAYLOAD_TOO_LARGE");
  });

  it("sets security headers", async () => {
    const res = await request(app).get("/api/health");

    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["x-powered-by"]).toBeUndefined();
  });
});
