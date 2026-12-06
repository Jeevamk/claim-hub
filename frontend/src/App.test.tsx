import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { AppRoutes } from "./App";
import { AuthProvider } from "./auth/AuthProvider";
import { ThemeProvider } from "./theme/ThemeProvider";

const customerProfile = {
  user: { _id: "u1", name: "James Carter", email: "customer@northwind.test", role: "customer", organizationId: "o1" },
  organization: { _id: "o1", name: "Northwind Insurance", slug: "northwind", status: "active" },
  permissions: ["claim:create", "claim:read_own", "policy:read_own"],
};

/** A tiny fake backend for the auth endpoints. */
const fakeServer = () =>
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = String(input);
    const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
    if (url === "/api/auth/login") {
      const { password } = JSON.parse(String(init?.body));
      return password === "Password123!"
        ? json(200, { success: true, data: { token: "t", user: customerProfile.user } })
        : json(401, { success: false, error: { code: "INVALID_CREDENTIALS", message: "Invalid email or password" } });
    }
    if (url === "/api/auth/me") return json(200, { success: true, data: customerProfile });
    if (url === "/api/auth/forgot-password") {
      return json(202, { success: true, data: { message: "If an account exists for this email, we've sent a link to reset the password." } });
    }
    if (url === "/api/auth/reset-password") {
      const { token } = JSON.parse(String(init?.body));
      return token === "good-token"
        ? json(200, { success: true, data: { message: "Your password has been changed." } })
        : json(400, { success: false, error: { code: "INVALID_RESET_TOKEN", message: "This reset link is invalid or has expired. Please request a new one." } });
    }
    return json(404, { success: false, error: { code: "NOT_FOUND", message: "Not found" } });
  });

const renderApp = (path: string) =>
  render(
    <ThemeProvider>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <AuthProvider>
          <MemoryRouter initialEntries={[path]}>
            <AppRoutes />
          </MemoryRouter>
        </AuthProvider>
      </QueryClientProvider>
    </ThemeProvider>,
  );

describe("sign in", () => {
  it("sends visitors to the login page, then into their own area", async () => {
    fakeServer();
    const user = userEvent.setup();
    renderApp("/my-claims");

    expect(await screen.findByRole("heading", { name: "Sign in" })).toBeInTheDocument();
    await user.type(screen.getByLabelText("Email"), "customer@northwind.test");
    await user.type(screen.getByLabelText("Password"), "Password123!");
    await user.click(screen.getByRole("button", { name: "Sign in" }));

    expect(await screen.findByRole("heading", { name: "My claims" })).toBeInTheDocument();
    const nav = screen.getAllByRole("navigation", { name: "Main" })[0];
    expect(nav).toHaveTextContent("New claim");
    expect(nav).not.toHaveTextContent("Products");
  });

  it("shows the server's message when the password is wrong", async () => {
    fakeServer();
    const user = userEvent.setup();
    renderApp("/login");

    await user.type(await screen.findByLabelText("Email"), "customer@northwind.test");
    await user.type(screen.getByLabelText("Password"), "wrong");
    await user.click(screen.getByRole("button", { name: "Sign in" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Invalid email or password");
  });

  it("shows and hides the typed password with the eye button", async () => {
    fakeServer();
    const user = userEvent.setup();
    renderApp("/login");

    const password = await screen.findByLabelText("Password");
    await user.type(password, "secret");
    expect(password).toHaveAttribute("type", "password");

    await user.click(screen.getByRole("button", { name: "Show password" }));
    expect(password).toHaveAttribute("type", "text");
    expect(password).toHaveValue("secret");

    await user.click(screen.getByRole("button", { name: "Hide password" }));
    expect(password).toHaveAttribute("type", "password");
  });

  it("takes people to their own home page instead of a screen outside their role", async () => {
    fakeServer();
    localStorage.setItem("claimhub.token", "t");
    renderApp("/products");
    expect(await screen.findByRole("heading", { name: "My claims" })).toBeInTheDocument();
    expect(screen.queryByText(/don't have access/)).not.toBeInTheDocument();
  });

  it("after sign-in, ignores a remembered page the new user cannot open", async () => {
    // e.g. an admin's session ended on /products, then a customer signs in on that browser
    fakeServer();
    const user = userEvent.setup();
    renderApp("/products");

    await user.type(await screen.findByLabelText("Email"), "customer@northwind.test");
    await user.type(screen.getByLabelText("Password"), "Password123!");
    await user.click(screen.getByRole("button", { name: "Sign in" }));

    expect(await screen.findByRole("heading", { name: "My claims" })).toBeInTheDocument();
  });

  it("switches between light and dark mode", async () => {
    fakeServer();
    const user = userEvent.setup();
    renderApp("/login");

    await user.click(await screen.findByRole("button", { name: "Switch to dark mode" }));
    expect(document.documentElement).toHaveClass("dark");
    expect(localStorage.getItem("claimhub.theme")).toBe("dark");
  });
});

describe("forgot password", () => {
  it("asks for an email from the sign-in page and confirms the link was sent", async () => {
    fakeServer();
    const user = userEvent.setup();
    renderApp("/login");

    await user.click(await screen.findByRole("link", { name: "Forgot password?" }));
    expect(await screen.findByRole("heading", { name: "Forgot your password?" })).toBeInTheDocument();

    await user.type(screen.getByLabelText("Email"), "officer@northwind.test");
    await user.click(screen.getByRole("button", { name: "Send reset link" }));

    expect(await screen.findByRole("heading", { name: "Check your email" })).toBeInTheDocument();
    expect(screen.getByText(/If an account exists for this email/)).toBeInTheDocument();
    const call = vi.mocked(fetch).mock.calls.find(([url]) => String(url) === "/api/auth/forgot-password");
    expect(JSON.parse(String(call?.[1]?.body))).toEqual({ email: "officer@northwind.test" });
  });

  it("sets a new password from the emailed link, then goes to sign in", async () => {
    fakeServer();
    const user = userEvent.setup();
    renderApp("/reset-password?token=good-token");

    await user.type(await screen.findByLabelText("New password"), "BrandNew-Pass9");
    await user.type(screen.getByLabelText("Confirm new password"), "Different-1");
    await user.click(screen.getByRole("button", { name: "Change password" }));
    expect(await screen.findByText("The passwords do not match")).toBeInTheDocument();

    await user.clear(screen.getByLabelText("Confirm new password"));
    await user.type(screen.getByLabelText("Confirm new password"), "BrandNew-Pass9");
    await user.click(screen.getByRole("button", { name: "Change password" }));

    expect(await screen.findByRole("heading", { name: "Sign in" })).toBeInTheDocument();
    const call = vi.mocked(fetch).mock.calls.find(([url]) => String(url) === "/api/auth/reset-password");
    expect(JSON.parse(String(call?.[1]?.body))).toEqual({ token: "good-token", password: "BrandNew-Pass9" });
  });

  it("explains an expired or used link and offers a new one", async () => {
    fakeServer();
    const user = userEvent.setup();
    renderApp("/reset-password?token=used-token");

    await user.type(await screen.findByLabelText("New password"), "BrandNew-Pass9");
    await user.type(screen.getByLabelText("Confirm new password"), "BrandNew-Pass9");
    await user.click(screen.getByRole("button", { name: "Change password" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("invalid or has expired");
    expect(screen.getByRole("link", { name: "Request a new link" })).toHaveAttribute("href", "/forgot-password");
  });

  it("says so when the page is opened without a link", async () => {
    fakeServer();
    renderApp("/reset-password");
    expect(await screen.findByRole("alert")).toHaveTextContent("needs the link from your reset email");
  });
});
