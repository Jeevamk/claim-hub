import { describe, expect, it } from "vitest";
import request from "supertest";
import type { FormSchema } from "@claimhub/shared";
import app from "../src/app";
import { runInOrganization } from "../src/context/requestContext";
import { FormVersion } from "../src/modules/forms/form.model";
import { ImmutableRecordError } from "../src/plugins/immutablePlugin";
import { bearer, claimFormSchema, createClaimableProduct, createPublishedForm, createTwoOrganizations } from "./helpers";

const withExtraField = (schema: FormSchema, key = "towingCost"): FormSchema => ({
  sections: [{ ...schema.sections[0], fields: [...schema.sections[0].fields, { key, label: "Extra", type: "number" }] }],
});

const cyclicSchema: FormSchema = {
  sections: [
    {
      key: "s",
      title: "S",
      fields: [
        { key: "a", label: "A", type: "number", calculate: { op: "+", args: [{ var: "b" }, 1] } },
        { key: "b", label: "B", type: "number", calculate: { op: "+", args: [{ var: "a" }, 1] } },
      ],
    },
  ],
};

const setup = async () => {
  const orgs = await createTwoOrganizations();
  const admin = bearer(orgs.a.org_admin);

  const createForm = async (schema: FormSchema = claimFormSchema()) => {
    const res = await request(app).post("/api/forms").set("Authorization", admin).send({ name: "Vehicle claim", schema });
    expect(res.status).toBe(201);
    return res.body.data.form as { _id: string; draft: { revision: number } };
  };

  const saveDraft = (id: string, schema: unknown, revision: number) =>
    request(app).put(`/api/forms/${id}/draft`).set("Authorization", admin).send({ schema, revision });

  const publish = (id: string, revision: number, token = admin) =>
    request(app).post(`/api/forms/${id}/publish`).set("Authorization", token).send({ revision });

  return { ...orgs, admin, createForm, saveDraft, publish };
};

describe("form drafts", () => {
  it("creates a form with a starter draft at revision 1", async () => {
    const { admin } = await setup();

    const res = await request(app).post("/api/forms").set("Authorization", admin).send({ name: "Travel claim" });

    expect(res.status).toBe(201);
    expect(res.body.data.form).toMatchObject({ latestVersion: 0, draft: { revision: 1 } });
    expect(res.body.data.form.draft.schema.sections[0].key).toBe("details");
  });

  it("saves drafts with problems but reports them for the builder", async () => {
    const { createForm, saveDraft } = await setup();
    const form = await createForm();

    const res = await saveDraft(form._id, cyclicSchema, 1);

    expect(res.status).toBe(200);
    expect(res.body.data.form.draft.revision).toBe(2);
    expect(res.body.data.issues[0]).toMatchObject({ code: "CIRCULAR_DEPENDENCY", message: "Circular dependency: a → b → a" });
  });

  it("rejects a draft whose JSON shape is broken", async () => {
    const { createForm, saveDraft } = await setup();
    const form = await createForm();

    const res = await saveDraft(form._id, { sections: "nope" }, 1);

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("INVALID_FORM_DEFINITION");
  });

  it("rejects a save based on a stale revision (no lost updates)", async () => {
    const { createForm, saveDraft } = await setup();
    const form = await createForm();

    await saveDraft(form._id, withExtraField(claimFormSchema(), "first"), 1).expect(200);
    const stale = await saveDraft(form._id, withExtraField(claimFormSchema(), "second"), 1);

    expect(stale.status).toBe(409);
    expect(stale.body.error).toMatchObject({ code: "REVISION_CONFLICT", details: { currentRevision: 2 } });
  });
});

describe("publishing versions", () => {
  it("publishes the draft as version 1", async () => {
    const { createForm, publish } = await setup();
    const form = await createForm();

    const res = await publish(form._id, 1);

    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ formId: form._id, version: 1 });
  });

  it("refuses to publish an invalid form and lists the problems", async () => {
    const { createForm, publish } = await setup();
    const form = await createForm(cyclicSchema);

    const res = await publish(form._id, 1);

    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("FORM_INVALID");
    expect(res.body.error.details[0].code).toBe("CIRCULAR_DEPENDENCY");
  });

  it("refuses to publish a revision other than the one reviewed", async () => {
    const { createForm, saveDraft, publish } = await setup();
    const form = await createForm();
    await saveDraft(form._id, withExtraField(claimFormSchema()), 1).expect(200);

    const res = await publish(form._id, 1);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("REVISION_CONFLICT");
  });

  it("refuses to publish when nothing changed", async () => {
    const { createForm, publish } = await setup();
    const form = await createForm();
    await publish(form._id, 1).expect(201);

    const res = await publish(form._id, 1);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("NO_CHANGES");
  });

  it("keeps older versions exactly as published when the draft changes", async () => {
    const { admin, createForm, saveDraft, publish } = await setup();
    const form = await createForm();
    await publish(form._id, 1).expect(201);

    // Edit the draft and publish version 2
    await saveDraft(form._id, withExtraField(claimFormSchema()), 1).expect(200);
    await publish(form._id, 2).expect(201);

    const v1 = await request(app).get(`/api/forms/${form._id}/versions/1`).set("Authorization", admin);
    const v2 = await request(app).get(`/api/forms/${form._id}/versions/2`).set("Authorization", admin);
    const list = await request(app).get(`/api/forms/${form._id}/versions`).set("Authorization", admin);

    expect(v1.body.data.schema).toEqual(claimFormSchema());
    expect(v2.body.data.schema).toEqual(withExtraField(claimFormSchema()));
    expect(list.body.data.map((v: { version: number }) => v.version)).toEqual([2, 1]);
    expect(list.body.data[0].schema).toBeUndefined();
  });

  it("lets only one of two simultaneous publishes win", async () => {
    const { orgA, createForm, publish } = await setup();
    const form = await createForm();

    const results = await Promise.all([publish(form._id, 1), publish(form._id, 1)]);

    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    const versions = await runInOrganization(String(orgA._id), () => FormVersion.countDocuments({ formId: form._id }));
    expect(versions).toBe(1);
  });

  it("blocks a version that would break a product's field mapping", async () => {
    const { a, admin, saveDraft, publish } = await setup();
    const { formId } = await createClaimableProduct(a.org_admin);

    // Remove the "claimAmount" field the product maps its claim amount to
    const schema = claimFormSchema();
    schema.sections[0].fields = schema.sections[0].fields.filter((f) => f.key !== "claimAmount");
    await saveDraft(formId, schema, 1).expect(200);

    const res = await publish(formId, 2, admin);
    expect(res.status).toBe(422);
    expect(res.body.error.details[0]).toContain('The claim amount field "claimAmount" does not exist');
  });
});

describe("published versions are immutable", () => {
  it("rejects any update or delete at the model level", async () => {
    const { a } = await setup();
    const { formId } = await createPublishedForm(a.org_admin);

    await runInOrganization(String(a.org_admin.organizationId), async () => {
      const version = await FormVersion.findOne({ formId });
      await expect(FormVersion.updateOne({ formId }, { $set: { schema: {} } })).rejects.toThrow(ImmutableRecordError);
      await expect(FormVersion.deleteMany({ formId })).rejects.toThrow(ImmutableRecordError);
      await expect(FormVersion.findOneAndUpdate({ formId }, { changeNote: "x" })).rejects.toThrow(ImmutableRecordError);

      version!.set("changeNote", "edited");
      await expect(version!.save()).rejects.toThrow(ImmutableRecordError);
      await expect(version!.deleteOne()).rejects.toThrow(ImmutableRecordError);
    });
  });
});

describe("form permissions and isolation", () => {
  it("lets only organization admins edit and publish", async () => {
    const { a, createForm } = await setup();
    const form = await createForm();

    for (const user of [a.claims_officer, a.reviewer, a.customer]) {
      const save = await request(app)
        .put(`/api/forms/${form._id}/draft`)
        .set("Authorization", bearer(user))
        .send({ schema: claimFormSchema(), revision: 1 });
      const publish = await request(app).post(`/api/forms/${form._id}/publish`).set("Authorization", bearer(user)).send({ revision: 1 });
      expect([save.status, publish.status]).toEqual([403, 403]);
    }
  });

  it("lets claim handlers read published versions but not drafts", async () => {
    const { a, createForm, publish } = await setup();
    const form = await createForm();
    await publish(form._id, 1).expect(201);

    const version = await request(app).get(`/api/forms/${form._id}/versions/1`).set("Authorization", bearer(a.reviewer));
    const draft = await request(app).get(`/api/forms/${form._id}`).set("Authorization", bearer(a.reviewer));
    expect([version.status, draft.status]).toEqual([200, 403]);
  });

  it("hides another organization's forms", async () => {
    const { b, createForm, publish } = await setup();
    const form = await createForm();
    await publish(form._id, 1).expect(201);

    const otherAdmin = bearer(b.org_admin);
    const get = await request(app).get(`/api/forms/${form._id}`).set("Authorization", otherAdmin);
    const version = await request(app).get(`/api/forms/${form._id}/versions/1`).set("Authorization", otherAdmin);
    const save = await request(app)
      .put(`/api/forms/${form._id}/draft`)
      .set("Authorization", otherAdmin)
      .send({ schema: claimFormSchema(), revision: 2 });
    const list = await request(app).get("/api/forms").set("Authorization", otherAdmin);

    expect([get.status, version.status, save.status]).toEqual([404, 404, 404]);
    expect(list.body.data).toEqual([]);
  });
});
