import "@testing-library/jest-dom/vitest";
import { cleanup, configure } from "@testing-library/react";
import { afterEach, vi } from "vitest";

// jsdom has no matchMedia; the theme provider asks for the OS colour scheme.
// A plain function (not vi.fn) so restoreAllMocks between tests leaves it in place.
Object.defineProperty(window, "matchMedia", {
  writable: true,
  value: (query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }),
});

// Node 25+ has its own global localStorage, which hides jsdom's and is unusable without --localstorage-file.
// When that happens, put a simple in-memory one in its place (Node 20/22 keep jsdom's).
if (typeof globalThis.localStorage?.clear !== "function") {
  const items = new Map<string, string>();
  const storage: Storage = {
    get length() {
      return items.size;
    },
    clear: () => items.clear(),
    getItem: (key) => items.get(key) ?? null,
    key: (index) => [...items.keys()][index] ?? null,
    removeItem: (key) => void items.delete(key),
    setItem: (key, value) => void items.set(key, String(value)),
  };
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: storage });
  Object.defineProperty(window, "localStorage", { configurable: true, value: storage });
}

// findBy*/waitFor wait up to 1s by default; lazily loaded screens can take longer on a busy machine or CI runner
configure({ asyncUtilTimeout: 5000 });

// jsdom does not lay out pages, so it has no scrolling; the claim form scrolls to the first error
Element.prototype.scrollIntoView = function scrollIntoView() {};

afterEach(() => {
  cleanup();
  localStorage.clear();
  document.documentElement.classList.remove("dark");
  vi.restoreAllMocks();
});
