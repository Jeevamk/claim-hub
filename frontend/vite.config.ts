import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { "@": path.resolve(__dirname, "src") },
  },
  server: {
    port: 5173,
    // The API is called on the same origin (/api) in every environment:
    // Vite forwards it in development, nginx does it in Docker.
    proxy: {
      "/api": { target: process.env.VITE_API_PROXY ?? "http://localhost:5000", changeOrigin: true },
    },
  },
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["src/test/setup.ts"],
    css: false,
    // UI tests type into real inputs; busy machines and CI runners need more than the 5s default
    testTimeout: 15_000,
  },
});
