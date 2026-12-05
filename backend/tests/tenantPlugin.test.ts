import { beforeEach, describe, expect, it } from "vitest";
import mongoose, { Schema, Types } from "mongoose";
import { runAsSystem, runInContext, runInOrganization } from "../src/context/requestContext";
import { organizationField, tenantPlugin, TenantIsolationError } from "../src/plugins/tenantPlugin";

const policySchema = new Schema({ organizationId: organizationField, label: String, amount: Number });
policySchema.plugin(tenantPlugin);
const Policy = mongoose.model("TestPolicy", policySchema);

const orgA = new Types.ObjectId().toString();
const orgB = new Types.ObjectId().toString();
const inA = <T>(fn: () => T) => runInOrganization(orgA, fn);
const inB = <T>(fn: () => T) => runInOrganization(orgB, fn);

describe("tenantPlugin", () => {
  beforeEach(async () => {
    await inA(() => Policy.create([{ label: "a1", amount: 10 }, { label: "a2", amount: 20 }]));
    await inB(() => Policy.create({ label: "b1", amount: 99 }));
  });

  it("refuses to run a query with no context at all", async () => {
    await expect(Policy.find()).rejects.toThrow(TenantIsolationError);
  });

  it("refuses a user context with no organization selected (e.g. Super Admin without header)", async () => {
    const run = runInContext({ role: "super_admin", organizationId: null, isSystem: false }, () =>
      Policy.find(),
    );
    await expect(run).rejects.toThrow(/No organization selected/);
  });

  it("stamps new documents with the current organization", async () => {
    const doc = await inA(() => Policy.create({ label: "new" }));
    expect(String(doc.organizationId)).toBe(orgA);
  });

  it("scopes find, findOne, countDocuments and distinct", async () => {
    await inA(async () => {
      expect((await Policy.find()).map((p) => p.label).sort()).toEqual(["a1", "a2"]);
      expect(await Policy.findOne({ label: "b1" })).toBeNull();
      expect(await Policy.countDocuments()).toBe(2);
      expect((await Policy.distinct("label")).sort()).toEqual(["a1", "a2"]);
    });
  });

  it("cannot be widened by passing another organizationId in the filter", async () => {
    const found = await inA(() => Policy.find({ organizationId: orgB }));
    expect(found).toHaveLength(0);
  });

  it("cannot read, update or delete another organization's document by id", async () => {
    const b1 = await inB(() => Policy.findOne({ label: "b1" }));

    await inA(async () => {
      expect(await Policy.findById(b1!._id)).toBeNull();
      expect((await Policy.updateOne({ _id: b1!._id }, { amount: 0 })).matchedCount).toBe(0);
      expect((await Policy.deleteMany({})).deletedCount).toBe(2); // only A's two
    });

    const stillThere = await inB(() => Policy.findById(b1!._id));
    expect(stillThere?.amount).toBe(99);
  });

  it("scopes aggregation pipelines", async () => {
    const [total] = await inA(() =>
      Policy.aggregate<{ sum: number }>([{ $group: { _id: null, sum: { $sum: "$amount" } } }]),
    );
    expect(total.sum).toBe(30);
  });

  it("rejects creating a document for another organization", async () => {
    await expect(inA(() => Policy.create({ label: "x", organizationId: orgB }))).rejects.toThrow(
      TenantIsolationError,
    );
  });

  it("stamps and checks insertMany documents", async () => {
    await inA(() => Policy.insertMany([{ label: "bulk" }]));
    expect(await inA(() => Policy.countDocuments({ label: "bulk" }))).toBe(1);

    await expect(inA(() => Policy.insertMany([{ label: "x", organizationId: orgB }]))).rejects.toThrow(
      TenantIsolationError,
    );
  });

  it("never lets an update move a document to another organization", async () => {
    await inA(() => Policy.updateMany({}, { $set: { organizationId: orgB } }));
    expect(await inA(() => Policy.countDocuments())).toBe(2);
  });

  it("blocks operations that cannot be scoped", async () => {
    await expect(inA(() => Policy.estimatedDocumentCount())).rejects.toThrow(TenantIsolationError);
  });

  it("lets trusted system code read across organizations", async () => {
    expect(await runAsSystem(() => Policy.countDocuments())).toBe(3);
  });

  it("keeps concurrent contexts separate across async boundaries", async () => {
    const countAfterDelay = (org: string) =>
      runInOrganization(org, async () => {
        await new Promise((resolve) => setTimeout(resolve, Math.random() * 20));
        return Policy.countDocuments();
      });

    const results = await Promise.all(
      Array.from({ length: 20 }, (_, i) => countAfterDelay(i % 2 ? orgA : orgB)),
    );
    results.forEach((count, i) => expect(count).toBe(i % 2 ? 2 : 1));
  });
});
