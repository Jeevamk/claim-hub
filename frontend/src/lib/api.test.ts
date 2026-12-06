import { describe, expect, it, vi } from "vitest";
import { api, ApiError, buildQuery, UNAUTHORIZED_EVENT } from "./api";
import { session } from "./session";

const respond = (status: number, body: unknown) =>
  vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }));

describe("api client", () => {
  it("sends the token and, for Super Admins, the selected organization", async () => {
    session.setToken("abc");
    session.setOrganizationId("org-1");
    const fetchMock = respond(200, { success: true, data: { ok: true } });

    await expect(api.get("/claims", { status: ["approved", "rejected"], search: "", page: 2 })).resolves.toEqual({ ok: true });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/claims?status=approved%2Crejected&page=2");
    const headers = init!.headers as Headers;
    expect(headers.get("Authorization")).toBe("Bearer abc");
    expect(headers.get("X-Organization-Id")).toBe("org-1");
  });

  it("turns error responses into ApiError with field details", async () => {
    respond(422, {
      success: false,
      error: { code: "VALIDATION_FAILED", message: "Some answers need attention", details: [{ path: "amount", message: "Required" }] },
    });

    const error = await api.post("/claims/1/submit").catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 422, code: "VALIDATION_FAILED", message: "Some answers need attention" });
    expect((error as ApiError).fieldErrors).toEqual({ amount: "Required" });
  });

  it("announces a rejected token so the app can sign out", async () => {
    session.setToken("expired");
    respond(401, { success: false, error: { code: "UNAUTHORIZED", message: "Session expired" } });
    const listener = vi.fn();
    window.addEventListener(UNAUTHORIZED_EVENT, listener);

    await expect(api.get("/auth/me")).rejects.toThrow("Session expired");

    expect(listener).toHaveBeenCalledOnce();
    window.removeEventListener(UNAUTHORIZED_EVENT, listener);
  });

  it("reports network failures in plain words", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("Failed to fetch"));
    await expect(api.get("/health")).rejects.toMatchObject({ code: "NETWORK_ERROR" });
  });

  it("skips empty query values", () => {
    expect(buildQuery({ a: undefined, b: null, c: "", d: 0 })).toBe("?d=0");
  });
});
