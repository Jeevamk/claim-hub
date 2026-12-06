import type { ReactNode } from "react";
import { render } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router";
import { vi } from "vitest";
import { AuthProvider } from "@/auth/AuthProvider";
import { RequireAuth } from "@/auth/guards";
import { ThemeProvider } from "@/theme/ThemeProvider";

type Handler = (url: URL, init: RequestInit | undefined) => unknown | Promise<unknown>;

export const ok = (data: unknown, meta?: unknown) => ({ status: 200, body: { success: true, data, ...(meta ? { meta } : {}) } });
export const fail = (status: number, code: string, message: string) => ({ status, body: { success: false, error: { code, message } } });

/**
 * A fake API: each route ("GET /claims/1") returns { status, body }. Unknown
 * routes answer 404, so a test fails loudly when the UI calls something unexpected.
 * Every request is recorded for assertions.
 */
export const fakeApi = (routes: Record<string, Handler>) => {
  const calls: Array<{ method: string; path: string; search: URLSearchParams; body: unknown }> = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = new URL(String(input), "http://localhost");
    const method = init?.method ?? "GET";
    const path = url.pathname.replace(/^\/api/, "");
    const body = typeof init?.body === "string" ? JSON.parse(init.body) : init?.body;
    calls.push({ method, path, search: url.searchParams, body });
    const handler = routes[`${method} ${path}`];
    const result = (handler ? await handler(url, init) : fail(404, "NOT_FOUND", `No fake for ${method} ${path}`)) as { status: number; body: unknown };
    return new Response(JSON.stringify(result.body), { status: result.status });
  });
  return calls;
};

export const profile = (role: string, permissions: string[]) =>
  ok({
    user: { _id: "u1", name: "Test User", email: "user@test.dev", role, organizationId: "o1" },
    organization: { _id: "o1", name: "Northwind Insurance", slug: "northwind", status: "active" },
    permissions,
  });

/** Renders a page signed in, at a URL, with the real providers. */
export const renderPage = (element: ReactNode, { path = "/", route = "*" }: { path?: string; route?: string } = {}) => {
  localStorage.setItem("claimhub.token", "test-token");
  return render(
    <ThemeProvider>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <AuthProvider>
          <MemoryRouter initialEntries={[path]}>
            <Routes>
              {/* Like the app: pages render once the signed-in profile has loaded */}
              <Route element={<RequireAuth />}>
                <Route path={route} element={element} />
              </Route>
            </Routes>
          </MemoryRouter>
        </AuthProvider>
      </QueryClientProvider>
    </ThemeProvider>,
  );
};
