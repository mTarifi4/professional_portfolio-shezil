import { expect, test } from "@playwright/test";

// Each test starts from a fresh browser profile, so the demo data is the starting point.
test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("text-glucose-current")).toHaveText("124");
});

test("quick-logging a glucose reading updates the dashboard", async ({ page }) => {
  await page.getByTestId("button-quick-glucose").click();
  await page.getByTestId("input-log-value").fill("211");
  await page.getByTestId("button-save-log").click();

  await expect(page.getByTestId("status-toast")).toHaveText("Saved on this device.");
  await expect(page.getByTestId("text-glucose-current")).toHaveText("211");
  await expect(page.getByText("This demo reading is outside your saved target.", { exact: false })).toBeVisible();
});

test("logging a meal schedules a post-meal re-check reminder", async ({ page }) => {
  await page.getByTestId("button-quick-meal").click();
  await page.getByTestId("input-log-value").fill("Lentil soup");
  await page.getByTestId("button-save-log").click();
  await page.getByTestId("link-nav-planner").click();

  await expect(page.getByText("Post-meal glucose re-check", { exact: true })).toBeVisible();
});

test("the companion replies to a check-in", async ({ page }) => {
  const bubbles = page.locator(".chat-messages .bubble");
  await expect(bubbles).toHaveCount(1);
  await page.getByLabel("Write a check-in").fill("Feeling tired today");
  await page.getByTestId("button-send-chat").click();

  await expect(bubbles).toHaveCount(3);
  await expect(bubbles.nth(1)).toHaveText("Feeling tired today");
});

test("the logbook searches, filters, deletes, and exports", async ({ page }) => {
  await page.getByTestId("link-nav-logbook").click();
  const rows = page.locator("[data-testid^=row-log-]");
  await expect(rows).toHaveCount(15);

  await page.getByTestId("input-search-logbook").fill("Yogurt");
  await expect(rows).toHaveCount(1);
  await page.getByTestId("input-search-logbook").fill("");

  await page.getByTestId("select-log-filter").selectOption("glucose");
  await expect(rows).toHaveCount(9);
  await page.getByTestId("select-log-filter").selectOption("all");

  await page.locator("[data-testid^=button-delete-log-]").first().click();
  await expect(rows).toHaveCount(14);

  const download = page.waitForEvent("download");
  await page.getByTestId("button-export-csv").click();
  expect((await download).suggestedFilename()).toBe("shezil-logbook.csv");
});

test("the testing simulator shows illustrative arithmetic", async ({ page }) => {
  await page.getByTestId("button-open-simulator").click();
  await page.getByTestId("button-run-simulation").click();

  // 45 g / 12 + (145 − 110) / 50 = 4.45, shown to one decimal place.
  await expect(page.getByText("~4.5 demo units")).toBeVisible();
});

test("a CBT thought record is saved to the journal", async ({ page }) => {
  await page.getByTestId("link-nav-journal").click();
  await page.getByLabel("1 · Situation / trigger").fill("Missed a lunchtime check");
  await page.getByLabel("2 · Automatic thought").fill("I always get this wrong");
  await page.getByTestId("button-save-thought-record").click();

  await expect(page.locator(".entry-card")).toHaveCount(1);
  await expect(page.locator(".entry-card")).toContainText("Missed a lunchtime check");
});

test("reminders added in the planner persist across reloads", async ({ page }) => {
  await page.getByTestId("link-nav-planner").click();
  await page.getByTestId("input-reminder-title").fill("Basal check");
  await page.getByLabel("Time").fill("21:15");
  await page.getByTestId("button-save-reminder").click();
  await expect(page.getByText("Basal check")).toBeVisible();

  await page.reload();
  await expect(page.getByText("Basal check")).toBeVisible();
});

test("the app opens offline once it has been loaded", async ({ page, context }) => {
  await page.evaluate(() => navigator.serviceWorker.ready);
  // The second load runs under the service worker, which caches the built assets.
  await page.reload();
  await expect(page.getByTestId("text-glucose-current")).toBeVisible();

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByTestId("text-glucose-current")).toBeVisible();
});
