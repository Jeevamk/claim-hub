import { describe, expect, it } from "vitest";
import { PERMISSIONS } from "@claimhub/shared";
import { canVisit } from "./access";

const customer = { role: "customer" as const, permissions: ["claim:create", "claim:read_own", "policy:read_own"] as const, hasOrganization: true };
const reviewer = { role: "reviewer" as const, permissions: ["claim:read_all", "claim:decide", "dashboard:view"] as const, hasOrganization: true };

describe("canVisit", () => {
  it("follows each screen's permissions, including pages with ids", () => {
    expect(canVisit("/my-claims", customer)).toBe(true);
    expect(canVisit("/my-claims", reviewer)).toBe(false);
    expect(canVisit("/claims", reviewer)).toBe(true);
    expect(canVisit("/claims/abc123/edit", customer)).toBe(true);
    expect(canVisit("/forms/f1", reviewer)).toBe(false);
  });

  it("leaves shared pages to the API", () => {
    expect(canVisit("/claims/abc123", customer)).toBe(true);
    expect(canVisit("/settings", reviewer)).toBe(true);
  });

  it("keeps a Super Admin on platform screens until an organization is chosen", () => {
    const superAdmin = { role: "super_admin" as const, permissions: [...PERMISSIONS], hasOrganization: false };
    expect(canVisit("/organizations", superAdmin)).toBe(true);
    expect(canVisit("/dashboard", superAdmin)).toBe(false);
    expect(canVisit("/dashboard", { ...superAdmin, hasOrganization: true })).toBe(true);
  });
});
