import { describe, expect, it } from "vitest";
import jwt from "jsonwebtoken";
import request from "supertest";
import app from "../src/app";
import { runAsSystem } from "../src/context/requestContext";
import { Organization } from "../src/modules/organizations/organization.model";
import { User } from "../src/modules/users/user.model";
import { bearer, createOrganization, createUser, PASSWORD } from "./helpers";

const SECRET = process.env.JWT_SECRET!;

describe("POST /api/auth/login", () => {
  it("returns a token and the user without the password hash", async () => {
    const org = await createOrganization();
    const user = await createUser({ role: "claims_officer", organizationId: org._id });

    const res = await request(app).post("/api/auth/login").send({ email: user.email, password: PASSWORD });

    expect(res.status).toBe(200);
    expect(res.body.data.token).toEqual(expect.any(String));
    expect(res.body.data.user).toMatchObject({ email: user.email, role: "claims_officer" });
    expect(res.body.data.user.passwordHash).toBeUndefined();

    const reloaded = await runAsSystem(() => User.findById(user._id));
    expect(reloaded?.lastLoginAt).toBeInstanceOf(Date);
  });

  it("treats email case-insensitively", async () => {
    const user = await createUser({ role: "super_admin" });
    const res = await request(app)
      .post("/api/auth/login")
      .send({ email: user.email.toUpperCase(), password: PASSWORD });
    expect(res.status).toBe(200);
  });

  it("gives the same answer for a wrong password and an unknown email", async () => {
    const user = await createUser({ role: "super_admin" });

    const wrongPassword = await request(app)
      .post("/api/auth/login")
      .send({ email: user.email, password: "nope-nope" });
    const unknownEmail = await request(app)
      .post("/api/auth/login")
      .send({ email: "ghost@example.test", password: "nope-nope" });

    expect(wrongPassword.status).toBe(401);
    expect(unknownEmail.status).toBe(401);
    expect(wrongPassword.body).toEqual(unknownEmail.body);
  });

  it("blocks disabled accounts", async () => {
    const org = await createOrganization();
    const user = await createUser({ role: "reviewer", organizationId: org._id, isActive: false });

    const res = await request(app).post("/api/auth/login").send({ email: user.email, password: PASSWORD });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("ACCOUNT_DISABLED");
  });

  it("blocks users of suspended organizations", async () => {
    const org = await createOrganization({ status: "suspended" });
    const user = await createUser({ role: "customer", organizationId: org._id });

    const res = await request(app).post("/api/auth/login").send({ email: user.email, password: PASSWORD });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("ORGANIZATION_SUSPENDED");
  });
});

describe("GET /api/auth/me", () => {
  it("returns the user, organization and permissions", async () => {
    const org = await createOrganization({ name: "Gamma Mutual" });
    const user = await createUser({ role: "customer", organizationId: org._id });

    const res = await request(app).get("/api/auth/me").set("Authorization", bearer(user));

    expect(res.status).toBe(200);
    expect(res.body.data.organization.name).toBe("Gamma Mutual");
    expect(res.body.data.permissions).toContain("claim:create");
    expect(res.body.data.permissions).not.toContain("claim:decide");
  });

  it.each([
    ["missing", undefined, "UNAUTHORIZED"],
    ["malformed", "Bearer not-a-jwt", "INVALID_TOKEN"],
    ["wrong secret", `Bearer ${jwt.sign({}, "x".repeat(40), { subject: "abc" })}`, "INVALID_TOKEN"],
    ["unsigned (alg none)", `Bearer ${jwt.sign({}, "", { subject: "abc", algorithm: "none" })}`, "INVALID_TOKEN"],
    ["expired", `Bearer ${jwt.sign({}, SECRET, { subject: "abc", expiresIn: -10 })}`, "TOKEN_EXPIRED"],
  ])("rejects a %s token", async (_label, header, code) => {
    const req = request(app).get("/api/auth/me");
    if (header) req.set("Authorization", header);
    const res = await req;

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe(code);
  });

  it("rejects a valid token once the user is deactivated", async () => {
    const org = await createOrganization();
    const user = await createUser({ role: "reviewer", organizationId: org._id });
    const token = bearer(user);

    await runAsSystem(() => User.updateOne({ _id: user._id }, { isActive: false }));

    const res = await request(app).get("/api/auth/me").set("Authorization", token);
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("ACCOUNT_INACTIVE");
  });

  it("rejects a valid token once the organization is suspended", async () => {
    const org = await createOrganization();
    const user = await createUser({ role: "reviewer", organizationId: org._id });
    const token = bearer(user);

    await Organization.updateOne({ _id: org._id }, { status: "suspended" });

    const res = await request(app).get("/api/auth/me").set("Authorization", token);
    expect(res.status).toBe(403);
  });

  it("applies a role change immediately, without a new token", async () => {
    const org = await createOrganization();
    const admin = await createUser({ role: "org_admin", organizationId: org._id });
    const token = bearer(admin);

    await request(app).get("/api/users").set("Authorization", token).expect(200);
    await runAsSystem(() => User.updateOne({ _id: admin._id }, { role: "reviewer" }));
    await request(app).get("/api/users").set("Authorization", token).expect(403);
  });
});

describe("POST /api/auth/register", () => {
  it("creates a customer inside the chosen insurer", async () => {
    const org = await createOrganization();

    const res = await request(app).post("/api/auth/register").send({
      organizationSlug: org.slug,
      name: "Casey Customer",
      email: "casey@example.test",
      password: "Password123!",
    });

    expect(res.status).toBe(201);
    expect(res.body.data.user).toMatchObject({ role: "customer", organizationId: String(org._id) });
    expect(res.body.data.token).toEqual(expect.any(String));
  });

  it("rejects unknown or suspended insurers with 404", async () => {
    const suspended = await createOrganization({ status: "suspended" });

    for (const slug of ["no-such-insurer", suspended.slug]) {
      const res = await request(app)
        .post("/api/auth/register")
        .send({ organizationSlug: slug, name: "Casey", email: `c-${slug}@example.test`, password: "Password123!" });
      expect(res.status).toBe(404);
    }
  });

  it("rejects an email that is already registered", async () => {
    const org = await createOrganization();
    const existing = await createUser({ role: "customer", organizationId: org._id });

    const res = await request(app)
      .post("/api/auth/register")
      .send({ organizationSlug: org.slug, name: "Casey", email: existing.email, password: "Password123!" });
    expect(res.status).toBe(409);
  });

  it("enforces the password policy", async () => {
    const org = await createOrganization();
    const res = await request(app)
      .post("/api/auth/register")
      .send({ organizationSlug: org.slug, name: "Casey", email: "c@example.test", password: "short" });

    expect(res.status).toBe(400);
    expect(res.body.error.details[0].path).toBe("password");
  });
});
