import { describe, expect, it } from "vitest";
import { PERMISSIONS, type Permission } from "@claimhub/shared";
import { homePath, visibleNavigation } from "./navigation";

const labels = (...args: Parameters<typeof visibleNavigation>) =>
  visibleNavigation(...args).flatMap((section) => section.items.map((item) => item.label));

describe("navigation", () => {
  it("shows customers only their own area", () => {
    const customer: Permission[] = ["organization:read", "product:read", "policy:read_own", "form:read", "claim:create", "claim:read_own", "document:upload"];
    expect(labels("customer", customer, true)).toEqual(["My claims", "New claim", "My policies", "Settings"]);
  });

  it("names the queue after the person's job", () => {
    const reviewer: Permission[] = ["claim:read_all", "claim:decide", "document:verify", "dashboard:view"];
    expect(labels("reviewer", reviewer, true)).toEqual(["Dashboard", "Review queue", "My reviews", "Settings"]);
    expect(labels("claims_officer", reviewer, true)).toContain("Intake queue");
  });

  it("hides organization screens from a Super Admin until they pick an organization", () => {
    expect(labels("super_admin", [...PERMISSIONS], false)).toEqual(["Organizations", "Settings"]);
    expect(labels("super_admin", [...PERMISSIONS], true)).toContain("Products");
  });

  it("sends each role to its starting page", () => {
    expect(homePath("customer", true)).toBe("/my-claims");
    expect(homePath("claims_officer", true)).toBe("/claims");
    expect(homePath("super_admin", false)).toBe("/organizations");
  });
});
