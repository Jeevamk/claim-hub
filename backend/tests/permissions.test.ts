import { describe, expect, it } from "vitest";
import request from "supertest";
import app from "../src/app";
import { hasPermissions, PERMISSIONS, permissionsFor, ROLES, type Role } from "../src/modules/auth/permissions";
import { bearer, createTwoOrganizations } from "./helpers";

describe("role permission matrix", () => {
  it("gives Super Admin every permission", () => {
    expect(permissionsFor("super_admin")).toEqual(PERMISSIONS);
  });

  it("separates configuring approvals from deciding claims", () => {
    expect(hasPermissions("org_admin", ["workflow:manage"])).toBe(true);
    expect(hasPermissions("org_admin", ["claim:decide"])).toBe(false);
  });

  it("limits customers to their own claims", () => {
    expect(hasPermissions("customer", ["claim:create", "claim:read_own"])).toBe(true);
    expect(hasPermissions("customer", ["claim:read_all"])).toBe(false);
    expect(hasPermissions("customer", ["claim:decide"])).toBe(false);
  });

  it("requires every listed permission, not just one", () => {
    expect(hasPermissions("reviewer", ["claim:decide", "claim:review"])).toBe(false);
  });

  it("only ever grants known permissions", () => {
    for (const role of ROLES) {
      for (const permission of permissionsFor(role)) expect(PERMISSIONS).toContain(permission);
    }
  });
});

describe("API-level permission enforcement", () => {
  type Expectation = Record<Role, number>;

  const cases: Array<{ name: string; method: "get" | "post"; path: string; body?: () => object; expect: Expectation }> = [
    {
      name: "list organizations",
      method: "get",
      path: "/api/organizations",
      expect: { super_admin: 200, org_admin: 403, claims_officer: 403, reviewer: 403, customer: 403 },
    },
    {
      name: "create organization",
      method: "post",
      path: "/api/organizations",
      body: () => {
        const n = Math.random().toString(36).slice(2, 8);
        return { name: `New Org ${n}`, slug: `new-${n}`, admin: { name: "Ada Admin", email: `ada-${n}@example.test`, password: "Password123!" } };
      },
      expect: { super_admin: 201, org_admin: 403, claims_officer: 403, reviewer: 403, customer: 403 },
    },
    {
      name: "list users",
      method: "get",
      path: "/api/users",
      // Super Admin has the permission but must pick an organization first
      expect: { super_admin: 400, org_admin: 200, claims_officer: 403, reviewer: 403, customer: 403 },
    },
    {
      name: "create user",
      method: "post",
      path: "/api/users",
      body: () => ({ name: "Nina New", email: `nina-${Math.random()}@example.test`, password: "Password123!", role: "reviewer" }),
      expect: { super_admin: 400, org_admin: 201, claims_officer: 403, reviewer: 403, customer: 403 },
    },
    {
      name: "view own organization",
      method: "get",
      path: "/api/organizations/current",
      expect: { super_admin: 400, org_admin: 200, claims_officer: 200, reviewer: 200, customer: 200 },
    },
  ];

  for (const testCase of cases) {
    it(`enforces "${testCase.name}" for every role`, async () => {
      const { a, superAdmin } = await createTwoOrganizations();
      const usersByRole: Record<Role, { _id: never }> = { ...a, super_admin: superAdmin } as never;

      for (const role of ROLES) {
        let req = request(app)[testCase.method](testCase.path).set("Authorization", bearer(usersByRole[role]));
        if (testCase.body) req = req.send(testCase.body());
        const res = await req;

        expect({ role, status: res.status }).toEqual({ role, status: testCase.expect[role] });
      }
    });
  }

  it("does not let an organization admin create a Super Admin", async () => {
    const { a } = await createTwoOrganizations();

    const res = await request(app)
      .post("/api/users")
      .set("Authorization", bearer(a.org_admin))
      .send({ name: "Sneaky", email: "sneaky@example.test", password: "Password123!", role: "super_admin" });

    expect(res.status).toBe(400);
    expect(res.body.error.details[0].path).toBe("role");
  });

  it("does not let an admin change their own role or deactivate themselves", async () => {
    const { a } = await createTwoOrganizations();

    for (const body of [{ role: "reviewer" }, { isActive: false }]) {
      const res = await request(app)
        .patch(`/api/users/${a.org_admin._id}`)
        .set("Authorization", bearer(a.org_admin))
        .send(body);
      expect(res.status).toBe(422);
    }
  });

  it("lets an admin manage other users in their organization", async () => {
    const { a } = await createTwoOrganizations();

    const res = await request(app)
      .patch(`/api/users/${a.reviewer._id}`)
      .set("Authorization", bearer(a.org_admin))
      .send({ role: "claims_officer" });

    expect(res.status).toBe(200);
    expect(res.body.data.role).toBe("claims_officer");
  });
});
