import { describe, expect, it } from "vitest";
import request from "supertest";
import app from "../src/app";
import { Organization } from "../src/modules/organizations/organization.model";
import { bearer, createOrganization, createUser } from "./helpers";

const newOrganization = (overrides: Record<string, unknown> = {}) => ({
  name: "Delta Cover",
  slug: "delta-cover",
  contactEmail: "hello@delta.example.test",
  admin: { name: "Dana Admin", email: "dana@delta.example.test", password: "Password123!" },
  ...overrides,
});

describe("organizations (Super Admin)", () => {
  it("creates an organization together with its first admin", async () => {
    const superAdmin = await createUser({ role: "super_admin" });

    const res = await request(app)
      .post("/api/organizations")
      .set("Authorization", bearer(superAdmin))
      .send(newOrganization());

    expect(res.status).toBe(201);
    expect(res.body.data.organization).toMatchObject({ slug: "delta-cover", status: "active" });
    expect(res.body.data.admin).toMatchObject({
      role: "org_admin",
      organizationId: res.body.data.organization._id,
    });

    // The new admin can log in straight away
    await request(app)
      .post("/api/auth/login")
      .send({ email: "dana@delta.example.test", password: "Password123!" })
      .expect(200);
  });

  it("rejects a duplicate slug with 409", async () => {
    const superAdmin = await createUser({ role: "super_admin" });
    const existing = await createOrganization();

    const res = await request(app)
      .post("/api/organizations")
      .set("Authorization", bearer(superAdmin))
      .send(newOrganization({ slug: existing.slug }));

    expect(res.status).toBe(409);
  });

  it("rolls back the organization if its admin cannot be created", async () => {
    const superAdmin = await createUser({ role: "super_admin" });

    const res = await request(app)
      .post("/api/organizations")
      .set("Authorization", bearer(superAdmin))
      .send(newOrganization({ admin: { name: "Dup", email: superAdmin.email, password: "Password123!" } }));

    expect(res.status).toBe(409);
    expect(await Organization.exists({ slug: "delta-cover" })).toBeNull();
  });

  it("lists organizations with search and pagination", async () => {
    const superAdmin = await createUser({ role: "super_admin" });
    for (const name of ["Apple Mutual", "Apricot Assurance", "Banana Cover"]) await createOrganization({ name });

    const res = await request(app)
      .get("/api/organizations")
      .query({ search: "ap", limit: 1, sort: "name" })
      .set("Authorization", bearer(superAdmin));

    expect(res.status).toBe(200);
    expect(res.body.data.map((o: { name: string }) => o.name)).toEqual(["Apple Mutual"]);
    expect(res.body.meta).toEqual({ page: 1, limit: 1, total: 2, totalPages: 2 });
  });

  it("rejects sorting on fields outside the allow-list", async () => {
    const superAdmin = await createUser({ role: "super_admin" });

    const res = await request(app)
      .get("/api/organizations")
      .query({ sort: "-contactEmail" })
      .set("Authorization", bearer(superAdmin));

    expect(res.status).toBe(400);
  });

  it("suspends an organization, which locks its users out", async () => {
    const superAdmin = await createUser({ role: "super_admin" });
    const org = await createOrganization();
    const officer = await createUser({ role: "claims_officer", organizationId: org._id });

    await request(app)
      .patch(`/api/organizations/${org._id}`)
      .set("Authorization", bearer(superAdmin))
      .send({ status: "suspended" })
      .expect(200);

    const res = await request(app).get("/api/auth/me").set("Authorization", bearer(officer));
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("ORGANIZATION_SUSPENDED");
  });
});
