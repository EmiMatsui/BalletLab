import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

// The browser only talks to Vite, which forwards API calls. One origin means
// the API needs no CORS exceptions.
const api = process.env.API_PROXY_TARGET ?? "http://127.0.0.1:8000";

export default defineConfig({
  plugins: [react()],
  server: { port: 5173, strictPort: true, proxy: { "/api": api, "/readyz": api } },
  test: { environment: "jsdom", include: ["src/**/*.test.{ts,tsx}"], setupFiles: "src/test-setup.ts" },
});
