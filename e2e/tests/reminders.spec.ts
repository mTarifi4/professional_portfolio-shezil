import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { chromium, expect, test, type BrowserContext, type Page } from "@playwright/test";

// Web Push needs installed Google Chrome with a real (non-incognito) profile and
// reaches Google's push service, so this suite is opt-in.
test.skip(!process.env.E2E_PUSH, "Set E2E_PUSH=1 to run the Web Push suite (needs Google Chrome and internet).");
test.describe.configure({ mode: "serial" });

let profileDir: string;
let context: BrowserContext;
let page: Page;

test.beforeAll(async ({ baseURL }) => {
  profileDir = await mkdtemp(path.join(tmpdir(), "shezil-e2e-chrome-"));
  context = await chromium.launchPersistentContext(profileDir, {
    channel: "chrome",
    baseURL,
    permissions: ["notifications"],
  });
  page = context.pages()[0] ?? (await context.newPage());
});

test.afterAll(async () => {
  await context.close();
  await rm(profileDir, { recursive: true, force: true });
});

const remindersToggle = () => page.getByTestId("toggle-reminders");

async function serverReminders() {
  const token = await page.evaluate(() => localStorage.getItem("shezil.push.device.v1"));
  return page.request.get("/api/reminders", { headers: { "X-Shezil-Device": token ?? "" } });
}

test("enabling reminders subscribes this browser and syncs the schedule", async () => {
  await page.goto("/settings");
  await remindersToggle().click();
  await expect(remindersToggle()).toHaveAttribute("aria-pressed", "true", { timeout: 20_000 });

  const response = await serverReminders();
  expect(response.ok()).toBe(true);
  expect((await response.json()).reminders.map((reminder: { title: string }) => reminder.title))
    .toEqual(expect.arrayContaining(["Morning check-in", "Pause for lunch", "Evening reflection"]));
});

test("a reminder due now is delivered as a browser notification", async () => {
  test.setTimeout(90_000);
  const now = new Date();
  const time = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;

  await page.goto("/planner");
  await page.getByTestId("input-reminder-title").fill("E2E push check");
  await page.getByLabel("Time").fill(time);
  await page.getByTestId("button-save-reminder").click();

  // The scheduler polls every 15 seconds; the catch-up window covers a minute rollover.
  await expect
    .poll(
      () => page.evaluate(async () =>
        (await (await navigator.serviceWorker.ready).getNotifications()).map((notification) => notification.title),
      ),
      { timeout: 60_000, intervals: [2_000] },
    )
    .toContain("E2E push check");
});

test("disabling reminders removes the subscription from the server", async () => {
  await page.goto("/settings");
  await remindersToggle().click();
  await expect(remindersToggle()).toHaveAttribute("aria-pressed", "false", { timeout: 10_000 });

  expect((await serverReminders()).status()).toBe(404);
});
