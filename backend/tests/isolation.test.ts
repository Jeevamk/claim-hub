import { describe, expect, it } from "vitest";
import { Types } from "mongoose";
import request from "supertest";
import app from "../src/app";
import { runAsSystem } from "../src/context/requestContext";
import { User } from "../src/modules/users/user.model";
import { bearer, createTwoOrganizations, createUser } from "./helpers";

const ids = (users: Array<{ _id: string }>) => users.map((u) => u._id).sort();

describe("organization data isolation", () => {
  it("lists only users of the caller's organization", async () => {
    const { a, b, superAdmin } = await createTwoOrganizations();

    const res = await request(app).get("/api/users").set("Authorization", bearer(a.org_admin));

    expect(res.status).toBe(200);
    expect(ids(res.body.data)).toEqual(Object.values(a).map((u) => String(u._id)).sort());
    const returned = JSON.stringify(res.body);
    for (const user of [...Object.values(b), superAdmin]) expect(returned).not.toContain(String(user._id));
    expect(res.body.meta.total).toBe(4);
  });

  it("returns 404 (not 403) for another organization's user, without revealing it exists", async () => {
    const { a, b } = await createTwoOrganizations();

    const res = await request(app).get(`/api/users/${b.reviewer._id}`).set("Authorization", bearer(a.org_admin));
    const missing = await request(app)
      .get(`/api/users/${new Types.ObjectId()}`)
      .set("Authorization", bearer(a.org_admin));

    expect(res.status).toBe(404);
    expect(res.body).toEqual(missing.body);
  });

  it("cannot modify another organization's user", async () => {
    const { a, b } = await createTwoOrganizations();

    const res = await request(app)
      .patch(`/api/users/${b.reviewer._id}`)
      .set("Authorization", bearer(a.org_admin))
      .send({ isActive: false, role: "org_admin" });

    expect(res.status).toBe(404);
    const untouched = await runAsSystem(() => User.findById(b.reviewer._id).lean());
    expect(untouched).toMatchObject({ isActive: true, role: "reviewer" });
  });

  it("ignores an organizationId smuggled into the request body", async () => {
    const { orgA, orgB, a } = await createTwoOrganizations();

    const res = await request(app)
      .post("/api/users")
      .set("Authorization", bearer(a.org_admin))
      .send({
        name: "Mallory",
        email: "mallory@example.test",
        password: "Password123!",
        role: "reviewer",
        organizationId: String(orgB._id),
      });

    expect(res.status).toBe(201);
    expect(res.body.data.organizationId).toBe(String(orgA._id));
  });

  it("cannot find another organization's users through search", async () => {
    const { a, b } = await createTwoOrganizations();

    const res = await request(app)
      .get("/api/users")
      .query({ search: b.customer.email })
      .set("Authorization", bearer(a.org_admin));

    expect(res.body.data).toEqual([]);
  });

  it("shows each organization its own profile", async () => {
    const { orgA, orgB, a, b } = await createTwoOrganizations();

    const resA = await request(app).get("/api/organizations/current").set("Authorization", bearer(a.customer));
    const resB = await request(app).get("/api/organizations/current").set("Authorization", bearer(b.customer));

    expect(resA.body.data._id).toBe(String(orgA._id));
    expect(resB.body.data._id).toBe(String(orgB._id));
  });

  it("keeps concurrent requests from different organizations separate", async () => {
    const { a, b } = await createTwoOrganizations();
    const expectedA = Object.values(a).map((u) => String(u._id)).sort();
    const expectedB = Object.values(b).map((u) => String(u._id)).sort();

    const responses = await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        request(app).get("/api/users").set("Authorization", bearer(i % 2 ? a.org_admin : b.org_admin)),
      ),
    );

    responses.forEach((res, i) => expect(ids(res.body.data)).toEqual(i % 2 ? expectedA : expectedB));
  });
});

describe("User model invariant", () => {
  it("rejects a Super Admin inside an organization and an organization role without one", async () => {
    const { orgA } = await createTwoOrganizations();

    await expect(createUser({ role: "super_admin", organizationId: orgA._id })).rejects.toThrow(
      /Super Admins have no organization/,
    );
    await expect(createUser({ role: "reviewer", organizationId: null })).rejects.toThrow(
      /Super Admins have no organization/,
    );
  });
});

describe("Super Admin organization scoping", () => {
  it("works inside exactly the organization named in X-Organization-Id", async () => {
    const { orgB, b, superAdmin } = await createTwoOrganizations();

    const res = await request(app)
      .get("/api/users")
      .set("Authorization", bearer(superAdmin))
      .set("X-Organization-Id", String(orgB._id));

    expect(res.status).toBe(200);
    expect(ids(res.body.data)).toEqual(Object.values(b).map((u) => String(u._id)).sort());
  });

  it("creates users in the selected organization", async () => {
    const { orgB, superAdmin } = await createTwoOrganizations();

    const res = await request(app)
      .post("/api/users")
      .set("Authorization", bearer(superAdmin))
      .set("X-Organization-Id", String(orgB._id))
      .send({ name: "Bea Boss", email: "bea@example.test", password: "Password123!", role: "org_admin" });

    expect(res.status).toBe(201);
    expect(res.body.data.organizationId).toBe(String(orgB._id));
  });

  it("must select an organization for organization-owned data", async () => {
    const { superAdmin } = await createTwoOrganizations();

    const res = await request(app).get("/api/users").set("Authorization", bearer(superAdmin));
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("ORGANIZATION_REQUIRED");
  });

  it.each(["not-an-id", String(new Types.ObjectId())])("rejects unknown organization %s", async (header) => {
    const { superAdmin } = await createTwoOrganizations();

    const res = await request(app)
      .get("/api/users")
      .set("Authorization", bearer(superAdmin))
      .set("X-Organization-Id", header);
    expect(res.status).toBe(404);
  });

  it("ignores X-Organization-Id from anyone who is not a Super Admin", async () => {
    const { orgB, a } = await createTwoOrganizations();

    const res = await request(app)
      .get("/api/users")
      .set("Authorization", bearer(a.org_admin))
      .set("X-Organization-Id", String(orgB._id));

    expect(res.status).toBe(200);
    expect(ids(res.body.data)).toEqual(Object.values(a).map((u) => String(u._id)).sort());
  });
});
