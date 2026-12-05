import { describe, expect, it } from "vitest";
import { runInOrganization } from "../src/context/requestContext";
import { AuditLog } from "../src/modules/audit/audit.model";
import { ImmutableRecordError } from "../src/plugins/immutablePlugin";
import { as, setupClaims, submitClaim } from "./helpers";

describe("notifications", () => {
  it("lists only my notifications with an unread count, and marks them read", async () => {
    const { a, policy } = await setupClaims();
    await submitClaim(a.customer, policy._id);
    await submitClaim(a.customer, policy._id);

    const inbox = await as(a.customer).get("/api/notifications");
    expect(inbox.body.meta).toMatchObject({ total: 2, unread: 2 });

    const first = inbox.body.data[0];
    await as(a.customer).patch(`/api/notifications/${first._id}/read`).expect(200);
    expect((await as(a.customer).get("/api/notifications?unread=true")).body.meta.total).toBe(1);

    await as(a.customer).post("/api/notifications/read-all").expect(200);
    expect((await as(a.customer).get("/api/notifications")).body.meta.unread).toBe(0);
  });

  it("cannot read or mark another user's notifications", async () => {
    const { a, policy } = await setupClaims();
    await submitClaim(a.customer, policy._id);
    const customerNote = (await as(a.customer).get("/api/notifications")).body.data[0];

    expect((await as(a.claims_officer).patch(`/api/notifications/${customerNote._id}/read`)).status).toBe(404);
    const officerInbox = (await as(a.claims_officer).get("/api/notifications")).body.data;
    expect(officerInbox.map((n: { _id: string }) => n._id)).not.toContain(customerNote._id);
  });
});

describe("audit log", () => {
  it("records claim actions and is readable by admins only", async () => {
    const { a, policy } = await setupClaims();
    const claim = await submitClaim(a.customer, policy._id);
    await as(a.claims_officer).post(`/api/claims/${claim._id}/actions`, { type: "approve" }).expect(200);

    const res = await as(a.org_admin).get(`/api/audit-logs?entityType=claim&entityId=${claim._id}`);
    expect(res.status).toBe(200);
    expect(res.body.data.map((e: { action: string }) => e.action)).toEqual([
      "claim.approved",
      "claim.stage_entered",
      "claim.submitted",
      "claim.answers_changed",
      "claim.created",
    ]);
    expect(res.body.data[0]).toMatchObject({ actorRole: "claims_officer", actorId: { name: a.claims_officer.name } });

    expect((await as(a.claims_officer).get("/api/audit-logs")).status).toBe(403);
  });

  it("cannot be edited or deleted", async () => {
    const { a, policy } = await setupClaims();
    await submitClaim(a.customer, policy._id);

    await runInOrganization(String(a.org_admin.organizationId), async () => {
      await expect(AuditLog.updateMany({}, { $set: { action: "tampered" } })).rejects.toThrow(ImmutableRecordError);
      await expect(AuditLog.deleteMany({})).rejects.toThrow(ImmutableRecordError);
    });
  });
});
