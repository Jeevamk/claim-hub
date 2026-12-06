import { beforeEach, describe, expect, it, vi } from "vitest";
import jwt from "jsonwebtoken";
import request from "supertest";
import app from "../src/app";
import { runAsSystem, runInOrganization } from "../src/context/requestContext";
import { AuditLog } from "../src/modules/audit/audit.model";
import { User } from "../src/modules/users/user.model";
import { outbox } from "../src/utils/mailer";
import { createOrganization, createUser, PASSWORD } from "./helpers";

const NEW_PASSWORD = "BrandNew-Pass9";
// The full suite runs files in parallel; give the background email more than the default 1s
const WAIT = { timeout: 5000 };

/** The token from the reset link in the newest email to this address. */
const linkTokenFor = async (email: string) => {
  // The request is handled after the reply is sent, so wait for its email
  const mail = await vi.waitFor(() => {
    const found = outbox.findLast((m) => m.to === email && m.subject.startsWith("Reset"));
    if (!found) throw new Error("no reset email yet");
    return found;
  }, WAIT);
  const url = new URL(/http\S+reset-password\?token=\S+/.exec(mail.text)![0]);
  expect(url.origin).toBe(process.env.CLIENT_URL);
  return url.searchParams.get("token")!;
};

const requestReset = (email: string) => request(app).post("/api/auth/forgot-password").send({ email });
const reset = (token: string, password = NEW_PASSWORD) =>
  request(app).post("/api/auth/reset-password").send({ token, password });
const login = (email: string, password: string) => request(app).post("/api/auth/login").send({ email, password });

beforeEach(() => {
  outbox.length = 0;
});

describe("POST /api/auth/forgot-password", () => {
  it("emails a reset link and stores only a hash of its token", async () => {
    const org = await createOrganization();
    const user = await createUser({ role: "claims_officer", organizationId: org._id });

    const res = await requestReset(user.email.toUpperCase());
    expect(res.status).toBe(202);

    const token = await linkTokenFor(user.email);
    const stored = await runAsSystem(() =>
      User.findById(user._id).select("+passwordResetTokenHash +passwordResetExpiresAt").lean(),
    );
    expect(stored?.passwordResetTokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(stored?.passwordResetTokenHash).not.toContain(token);
    expect(stored!.passwordResetExpiresAt!.getTime()).toBeGreaterThan(Date.now());
  });

  it("answers the same for an unknown email and sends nothing", async () => {
    const user = await createUser({ role: "super_admin" });

    const known = await requestReset(user.email);
    const unknown = await requestReset("ghost@example.test");

    expect(unknown.status).toBe(known.status);
    expect(unknown.body).toEqual(known.body);
    await linkTokenFor(user.email);
    expect(outbox.filter((m) => m.to === "ghost@example.test")).toHaveLength(0);
  });

  it("sends nothing to disabled accounts or users of suspended organizations", async () => {
    const active = await createOrganization();
    const suspended = await createOrganization({ status: "suspended" });
    const disabled = await createUser({ role: "reviewer", organizationId: active._id, isActive: false });
    const blocked = await createUser({ role: "reviewer", organizationId: suspended._id });
    const control = await createUser({ role: "reviewer", organizationId: active._id });

    for (const user of [disabled, blocked, control]) await requestReset(user.email).expect(202);

    // Requests are handled in order, so once the control email arrives the others are done
    await linkTokenFor(control.email);
    expect(outbox.map((m) => m.to)).toEqual([control.email]);
  });

  it("validates the email", async () => {
    const res = await request(app).post("/api/auth/forgot-password").send({ email: "not-an-email" });
    expect(res.status).toBe(400);
  });
});

describe("POST /api/auth/reset-password", () => {
  it("sets the new password; the old one stops working", async () => {
    const org = await createOrganization();
    const user = await createUser({ role: "customer", organizationId: org._id });
    await requestReset(user.email);

    const res = await reset(await linkTokenFor(user.email));
    expect(res.status).toBe(200);

    await login(user.email, PASSWORD).expect(401);
    await login(user.email, NEW_PASSWORD).expect(200);
    expect(outbox.at(-1)).toMatchObject({ to: user.email, subject: "Your ClaimHub password was changed" });
  });

  it("works only once", async () => {
    const user = await createUser({ role: "super_admin" });
    await requestReset(user.email);
    const token = await linkTokenFor(user.email);

    await reset(token).expect(200);
    const second = await reset(token, "Another-Pass9");
    expect(second.status).toBe(400);
    expect(second.body.error.code).toBe("INVALID_RESET_TOKEN");
    await login(user.email, NEW_PASSWORD).expect(200);
  });

  it("refuses an expired link", async () => {
    const user = await createUser({ role: "super_admin" });
    await requestReset(user.email);
    const token = await linkTokenFor(user.email);
    await runAsSystem(() => User.updateOne({ _id: user._id }, { passwordResetExpiresAt: new Date(Date.now() - 1000) }));

    const res = await reset(token);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("INVALID_RESET_TOKEN");
  });

  it("only the newest link works", async () => {
    const user = await createUser({ role: "super_admin" });
    await requestReset(user.email);
    const first = await linkTokenFor(user.email);
    await requestReset(user.email);
    await vi.waitFor(() => expect(outbox.filter((m) => m.subject.startsWith("Reset"))).toHaveLength(2), WAIT);
    const second = await linkTokenFor(user.email);

    await reset(first).expect(400);
    await reset(second).expect(200);
  });

  it("refuses made-up tokens and enforces the password policy", async () => {
    await reset("x".repeat(43)).expect(400);

    const user = await createUser({ role: "super_admin" });
    await requestReset(user.email);
    const res = await reset(await linkTokenFor(user.email), "short");
    expect(res.status).toBe(400);
    expect(res.body.error.details[0].path).toBe("password");
  });

  it("signs out sessions that existed before the reset", async () => {
    const org = await createOrganization();
    const user = await createUser({ role: "reviewer", organizationId: org._id });
    // A session started a minute ago
    const oldToken = jwt.sign({ iat: Math.floor(Date.now() / 1000) - 60 }, process.env.JWT_SECRET!, {
      subject: String(user._id),
      expiresIn: "1h",
    });
    await request(app).get("/api/auth/me").set("Authorization", `Bearer ${oldToken}`).expect(200);

    await requestReset(user.email);
    await reset(await linkTokenFor(user.email)).expect(200);

    const res = await request(app).get("/api/auth/me").set("Authorization", `Bearer ${oldToken}`);
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("SESSION_EXPIRED");

    const fresh = await login(user.email, NEW_PASSWORD).expect(200);
    await request(app).get("/api/auth/me").set("Authorization", `Bearer ${fresh.body.data.token}`).expect(200);
  });

  it("records the request and the reset in the organization's audit log", async () => {
    const org = await createOrganization();
    const user = await createUser({ role: "claims_officer", organizationId: org._id });
    await requestReset(user.email);
    await reset(await linkTokenFor(user.email)).expect(200);

    const entries = await runInOrganization(String(org._id), () =>
      AuditLog.find({ entityType: "user", entityId: user._id }).sort({ at: 1, _id: 1 }).lean(),
    );
    expect(entries.map((e) => [e.action, e.actorId && String(e.actorId)])).toEqual([
      ["user.password_reset_requested", null],
      ["user.password_reset", String(user._id)],
    ]);
  });
});
