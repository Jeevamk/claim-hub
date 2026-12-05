import { describe, expect, it } from "vitest";
import request from "supertest";
import app from "../src/app";
import { runAsSystem } from "../src/context/requestContext";
import { AuditLog } from "../src/modules/audit/audit.model";
import { Claim } from "../src/modules/claims/claim.model";
import { Organization } from "../src/modules/organizations/organization.model";
import { Product } from "../src/modules/products/product.model";
import { DEMO_PASSWORD } from "../src/seed/catalog";
import { resetDatabase, seedDatabase } from "../src/seed/seeder";

describe("demo seeder", () => {
  it("creates the required data set through the real services", { timeout: 300_000 }, async () => {
    const now = new Date();
    await resetDatabase();
    const counts = await seedDatabase({ now });

    // The brief's minimums
    expect(counts).toMatchObject({ organizations: 3, users: 20, products: 5, forms: 5, workflows: 5, claims: 100 });

    const claims = await runAsSystem(() => Claim.find().lean());
    const byStatus: Record<string, number> = {};
    for (const claim of claims) byStatus[claim.status] = (byStatus[claim.status] ?? 0) + 1;
    expect(Object.keys(byStatus).sort()).toEqual(["approved", "draft", "in_review", "info_requested", "rejected"]);
    expect(byStatus.draft).toBe(8);

    // Every submitted claim has a believable, consistent history
    const submitted = claims.filter((c) => c.status !== "draft");
    for (const claim of submitted) {
      expect(claim.claimNumber).toMatch(/^CLM-/);
      expect(claim.submittedAt!.getTime()).toBeLessThanOrEqual(now.getTime());
      if (claim.decidedAt) expect(claim.decidedAt.getTime()).toBeGreaterThanOrEqual(claim.submittedAt!.getTime());
    }
    const submissions = await runAsSystem(() => AuditLog.countDocuments({ action: "claim.submitted" }));
    expect(submissions).toBe(submitted.length);
    expect(claims.some((c) => c.workflow?.escalated)).toBe(true);

    // A claim always belongs to the same organization as its product
    const products = await runAsSystem(() => Product.find().lean());
    const productOrg = new Map(products.map((p) => [String(p._id), String(p.organizationId)]));
    expect(claims.every((c) => productOrg.get(String(c.productId)) === String(c.organizationId))).toBe(true);

    // Versioning: older claims kept version 1 after version 2 was published
    const motor = products.find((p) => p.code === "NW-MOTOR")!;
    const thirdParty = products.find((p) => p.code === "SM-3RDPARTY")!;
    const formVersions = new Set(claims.filter((c) => String(c.productId) === String(motor._id)).map((c) => c.formVersion));
    const workflowVersions = new Set(
      submitted.filter((c) => String(c.productId) === String(thirdParty._id)).map((c) => c.workflowVersion),
    );
    expect([...formVersions].sort()).toEqual([1, 2]);
    expect([...workflowVersions].sort()).toEqual([1, 2]);

    // The demo logins work and see only their own organization's numbers
    const login = await request(app).post("/api/auth/login").send({ email: "admin@northwind.test", password: DEMO_PASSWORD });
    expect(login.status).toBe(200);
    const token = login.body.data.token ?? login.body.data.accessToken;
    const summary = await request(app).get("/api/dashboard/summary").set("Authorization", `Bearer ${token}`);
    const northwind = await runAsSystem(() => Organization.findOne({ slug: "northwind" }).lean());
    const northwindSubmitted = submitted.filter((c) => String(c.organizationId) === String(northwind!._id)).length;
    expect(summary.body.data.claims.total).toBe(northwindSubmitted);
  });
});
