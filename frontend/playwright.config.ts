import { defineConfig } from "@playwright/test";

// Expects the full stack to be running already (docker compose up).
export default defineConfig({
  testDir: "e2e",
  forbidOnly: !!process.env.CI,
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://127.0.0.1:5173",
    channel: process.env.PW_CHANNEL,
    // A generated test picture instead of a real camera. Permission still applies.
    launchOptions: { args: ["--use-fake-device-for-media-stream"] },
  },
  projects: [
    { name: "desktop", use: { viewport: { width: 1280, height: 800 } } },
    { name: "phone", use: { viewport: { width: 375, height: 700 } } },
  ],
});
