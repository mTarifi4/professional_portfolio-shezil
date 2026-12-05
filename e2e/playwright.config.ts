import { defineConfig, devices } from "@playwright/test";

// Separate ports so the suite can run while `pnpm dev` is up.
const WEB_PORT = "4173";
const API_PORT = "8181";

// Prefer the pnpm that launched the tests; it may not be on PATH.
const pnpm = process.env.npm_execpath ? `"${process.execPath}" "${process.env.npm_execpath}"` : "pnpm";

export default defineConfig({
  testDir: "./tests",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  reporter: "list",
  use: {
    baseURL: `http://localhost:${WEB_PORT}`,
    ...devices["Desktop Chrome"],
  },
  webServer: {
    // A production build is needed for the service worker's offline behaviour.
    command: `${pnpm} --workspace-root run preview --ephemeral`,
    url: `http://localhost:${WEB_PORT}/api/healthz`,
    env: { WEB_PORT, API_PORT },
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
    // Let the dev runner stop the API, web server, and database it started.
    gracefulShutdown: { signal: "SIGTERM", timeout: 15_000 },
  },
});
