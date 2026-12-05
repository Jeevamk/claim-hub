import { describe, expect, it } from "vitest";
import { FormCycleError, FormRuntime, validateSubmission, type FormSchema } from "../src";
import { NOW, op, v, validCollision, vehicleClaimForm } from "./fixtures";

const validate = (answers: unknown, mode: "draft" | "submit" = "submit") =>
  validateSubmission(vehicleClaimForm, answers, { now: NOW, mode });

const paths = (answers: unknown, mode?: "draft" | "submit") => validate(answers, mode).errors.map((e) => e.path);

describe("validateSubmission", () => {
  it("accepts a complete collision claim and fills in calculated fields", () => {
    const result = validate(validCollision());

    expect(result.errors).toEqual([]);
    expect(result.valid).toBe(true);
    expect(result.data).toMatchObject({ repairTotal: 2000, totalClaimed: 2150, policeReportNumber: "PR12345" });
  });

  it("reports every missing required field on submit", () => {
    expect(paths({})).toEqual(["incidentType", "incidentDate", "description", "damagedItems", "declaration"]);
  });

  it("skips required checks for drafts but still rejects bad values", () => {
    expect(paths({}, "draft")).toEqual([]);
    expect(validate({ incidentDate: "31/02/2026" }, "draft").errors).toEqual([
      { path: "incidentDate", code: "type", message: "Incident date must be a valid date (YYYY-MM-DD)" },
    ]);
  });

  describe("conditional logic", () => {
    it("requires a police report only for thefts", () => {
      const theft = { ...validCollision(), incidentType: "theft", policeReportNumber: undefined, vehicleRecovered: "no", vehicleValue: 20000 };
      expect(paths(theft)).toEqual(["policeReportNumber"]);

      const collision = { ...validCollision(), policeReportNumber: undefined };
      expect(paths(collision)).toEqual([]);
    });

    it("drops answers to hidden fields instead of storing them", () => {
      const weather = { ...validCollision(), incidentType: "weather", policeReportNumber: "PR999" };
      const result = validate(weather);

      expect(result.valid).toBe(true);
      expect(result.data).not.toHaveProperty("policeReportNumber");
    });

    it("branches whole sections on earlier answers", () => {
      // Theft: damage section disappears, theft section appears
      const theft = {
        ...validCollision(),
        incidentType: "theft",
        damagedItems: "garbage that would fail validation",
        towingCost: -5,
      };
      expect(paths(theft)).toEqual(["vehicleRecovered", "vehicleValue"]);

      const result = validate({ ...theft, vehicleRecovered: "no", vehicleValue: 18000 });
      expect(result.valid).toBe(true);
      expect(result.data).not.toHaveProperty("damagedItems");
      expect(result.data).not.toHaveProperty("towingCost");
      expect(result.data.totalClaimed).toBe(18000);
    });

    it("applies requiredWhen inside group rows using the row's own values", () => {
      const answers = validCollision();
      answers.damagedItems[1].receipt = undefined as never;
      expect(validate(answers).errors).toEqual([
        { path: "damagedItems[1].receipt", code: "required", message: "Receipt is required" },
      ]);
    });
  });

  describe("calculated fields", () => {
    it("ignores values sent by the client", () => {
      const result = validate({ ...validCollision(), repairTotal: 1, totalClaimed: 1 });
      expect(result.data).toMatchObject({ repairTotal: 2000, totalClaimed: 2150 });
    });

    it("are validated by form rules", () => {
      const answers = { ...validCollision(), damagedItems: [{ itemName: "Engine", amount: 60000, receipt: ["doc_9"] }] };
      expect(validate(answers).errors).toEqual([
        { path: "totalClaimed", code: "rule", message: "Total claimed exceeds the policy limit of 50,000" },
      ]);
    });
  });

  describe("repeatable groups", () => {
    it("reports errors with row-level paths", () => {
      const answers = { ...validCollision(), damagedItems: [{ itemName: "Door", amount: 100 }, { amount: "lots" }] };
      expect(paths(answers)).toEqual(["damagedItems[1].itemName", "damagedItems[1].amount"]);
    });

    it("enforces minimum and maximum rows", () => {
      expect(paths({ ...validCollision(), damagedItems: [] })).toEqual(["damagedItems"]);

      const six = Array.from({ length: 6 }, (_, i) => ({ itemName: `Part ${i}`, amount: 10 }));
      expect(validate({ ...validCollision(), damagedItems: six }).errors[0]).toMatchObject({ path: "damagedItems", code: "maxItems" });
    });

    it("rejects rows that are not objects", () => {
      expect(paths({ ...validCollision(), damagedItems: ["nope"] })).toContain("damagedItems[0]");
    });
  });

  describe("type and rule checks", () => {
    it.each([
      [{ incidentType: "earthquake" }, "incidentType", "option"],
      [{ incidentDate: "2026-04-01" }, "incidentDate", "max"],
      [{ incidentDate: "2026-01-01" }, "incidentDate", "rule"],
      [{ policeReportNumber: "PR-12" }, "policeReportNumber", "pattern"],
      [{ description: "Too short" }, "description", "minLength"],
      [{ towingCost: "150" }, "towingCost", "type"],
      [{ towingCost: -1 }, "towingCost", "min"],
      [{ declaration: "yes" }, "declaration", "type"],
    ])("rejects %j", (override, path, code) => {
      const errors = validate({ ...validCollision(), ...override }).errors;
      expect(errors).toContainEqual(expect.objectContaining({ path, code }));
    });

    it("treats an unticked required checkbox as missing", () => {
      expect(validate({ ...validCollision(), declaration: false }).errors[0]).toMatchObject({ path: "declaration", code: "required" });
    });

    it("drops unknown keys and ignores prototype tricks", () => {
      const answers = JSON.parse(JSON.stringify({ ...validCollision(), isAdmin: true }).replace("{", '{"__proto__":{"polluted":1},'));
      const result = validate(answers);

      expect(result.valid).toBe(true);
      expect(result.data).not.toHaveProperty("isAdmin");
      expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    });

    it("rejects answers that are not an object", () => {
      expect(validate(["a"]).errors[0]).toMatchObject({ path: "_form", code: "type" });
    });
  });
});

describe("FormRuntime", () => {
  it("answers live UI questions: visibility, required and calculated values", () => {
    const runtime = new FormRuntime(vehicleClaimForm, { incidentType: "theft" }, { now: NOW });

    expect(runtime.isSectionVisible("theftDetails")).toBe(true);
    expect(runtime.isSectionVisible("damage")).toBe(false);
    expect(runtime.isVisible("policeReportNumber")).toBe(true);
    expect(runtime.isRequired("policeReportNumber")).toBe(true);

    const collision = new FormRuntime(vehicleClaimForm, validCollision(), { now: NOW });
    expect(collision.value("totalClaimed")).toBe(2150);
    expect(collision.itemValue("damagedItems", 1, "amount")).toBe(1200);
    expect(collision.isItemRequired("damagedItems", 1, "receipt")).toBe(true);
    expect(collision.isItemRequired("damagedItems", 0, "receipt")).toBe(false);
  });

  it("stops at runtime if a schema with a loop slipped past analysis", () => {
    const looped: FormSchema = {
      sections: [
        {
          key: "s",
          title: "S",
          fields: [
            { key: "a", label: "A", type: "number", calculate: op("+", v("b"), 1) },
            { key: "b", label: "B", type: "number", calculate: op("+", v("a"), 1) },
          ],
        },
      ],
    };
    expect(() => new FormRuntime(looped, {}).value("a")).toThrow(FormCycleError);
  });
});
