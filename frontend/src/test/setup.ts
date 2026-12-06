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
