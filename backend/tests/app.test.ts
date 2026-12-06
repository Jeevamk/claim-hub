import { describe, expect, it } from "vitest";
import request from "supertest";
import app from "../src/app";

describe("app", () => {
  it("GET /api/health returns ok", async () => {
    const res = await request(app).get("/api/health");

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ success: true, data: { status: "ok", environment: "test" } });
  });

  it("lets only the web app's origin call the API from another site", async () => {
    const allowed = await request(app)
      .options("/api/auth/login")
      .set("Origin", "http://localhost:5173")
      .set("Access-Control-Request-Method", "POST")
      .set("Access-Control-Request-Headers", "authorization,content-type,x-organization-id");
    expect(allowed.headers["access-control-allow-origin"]).toBe("http://localhost:5173");
    expect(allowed.headers["access-control-allow-headers"]).toMatch(/x-organization-id/);

    const download = await request(app).get("/api/health").set("Origin", "http://localhost:5173");
    expect(download.headers["access-control-expose-headers"]).toBe("Content-Disposition");

    const other = await request(app).get("/api/health").set("Origin", "https://evil.example");
    expect(other.headers["access-control-allow-origin"]).toBeUndefined();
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
