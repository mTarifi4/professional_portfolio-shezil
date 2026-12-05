import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { SyncDeviceRemindersResponse } from "@workspace/api-zod";
import { db, shezilRemindersTable } from "@workspace/db";
import { env } from "../lib/env";
import { newDeviceToken, resetDatabase, startTestServer } from "../test/fixtures";

let server: Awaited<ReturnType<typeof startTestServer>>;
let token: string;

beforeAll(async () => {
  server = await startTestServer();
});
afterAll(() => server.close());
beforeEach(async () => {
  await resetDatabase();
  token = newDeviceToken();
});

function call(path: string, init: { method?: string; body?: unknown; token?: string } = {}) {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (init.token) headers["X-Shezil-Device"] = init.token;
  return fetch(`${server.url}${path}`, {
    method: init.method ?? "GET",
    headers,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
}

function subscribe() {
  return call("/push/subscription", {
    method: "PUT",
    token,
    body: { endpoint: "https://push.example.test/abc", keys: { p256dh: "p256dh", auth: "auth" } },
  });
}

function sync(reminders: unknown[], timezone = "America/New_York") {
  return call("/reminders", { method: "PUT", token, body: { timezone, reminders } });
}

/** Reads a reminder list response, checking it against the API contract. */
async function schedule(response: Response | Promise<Response>) {
  return SyncDeviceRemindersResponse.parse(await (await response).json());
}

const minutesFromNow = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString();

describe("push routes", () => {
  it("serves the configured VAPID public key", async () => {
    const response = await call("/push/public-key");
    expect(await response.json()).toEqual({ publicKey: env.VAPID_PUBLIC_KEY });
  });

  it("rejects a missing device token and an insecure endpoint", async () => {
    expect((await call("/push/subscription", { method: "PUT", body: {} })).status).toBe(400);
    const insecure = await call("/push/subscription", {
      method: "PUT",
      token,
      body: { endpoint: "http://push.example.test/abc", keys: { p256dh: "p", auth: "a" } },
    });
    expect(insecure.status).toBe(400);
  });

  it("removes the device and its reminders on unsubscribe", async () => {
    await subscribe();
    await sync([{ id: "r1", title: "Morning", kind: "custom", enabled: true, time: "08:00" }]);

    expect((await call("/push/subscription", { method: "DELETE", token })).status).toBe(204);
    expect((await call("/reminders", { token })).status).toBe(404);
    expect(await db.select().from(shezilRemindersTable)).toEqual([]);
  });
});

describe("reminder routes", () => {
  it("requires a push subscription", async () => {
    expect((await call("/reminders", { token })).status).toBe(404);
    expect((await sync([])).status).toBe(404);
  });

  it.each([
    ["an unknown timezone", [], "Mars/Olympus_Mons"],
    ["duplicate ids", [
      { id: "r1", title: "A", kind: "custom", enabled: true, time: "08:00" },
      { id: "r1", title: "B", kind: "custom", enabled: true, time: "09:00" },
    ], "UTC"],
    ["both a daily time and a date", [
      { id: "r1", title: "A", kind: "custom", enabled: true, time: "08:00", scheduledAt: minutesFromNow(5) },
    ], "UTC"],
    ["a daily post-meal reminder", [{ id: "r1", title: "A", kind: "post-meal", enabled: true, time: "08:00" }], "UTC"],
  ])("rejects %s", async (_case, reminders, timezone) => {
    await subscribe();
    expect((await sync(reminders, timezone)).status).toBe(400);
  });

  it("stores the schedule, switching off one-time reminders already missed", async () => {
    await subscribe();
    const response = await sync([
      { id: "daily", title: "Morning", kind: "medication", enabled: true, time: "08:00" },
      { id: "soon", title: "Re-check", kind: "post-meal", enabled: true, scheduledAt: minutesFromNow(30) },
      { id: "missed", title: "Old", kind: "post-meal", enabled: true, scheduledAt: minutesFromNow(-60) },
    ]);

    expect(response.status).toBe(200);
    const body = await schedule(response);
    expect(body.timezone).toBe("America/New_York");
    expect(Object.fromEntries(body.reminders.map((r) => [r.id, r.enabled])))
      .toEqual({ daily: true, soon: true, missed: false });
    expect(await schedule(call("/reminders", { token }))).toEqual(body);
  });

  it("keeps delivery history when only the title changes and clears it when the time changes", async () => {
    await subscribe();
    await sync([{ id: "r1", title: "Morning", kind: "custom", enabled: true, time: "08:00" }]);
    const sentAt = new Date("2026-07-15T12:00:05Z");
    await db.update(shezilRemindersTable).set({ lastSentAt: sentAt });

    const renamed = await schedule(sync([{ id: "r1", title: "Wake up", kind: "custom", enabled: true, time: "08:00" }]));
    expect(renamed.reminders[0]).toMatchObject({ title: "Wake up", lastSentAt: sentAt.toISOString() });

    const moved = await schedule(sync([{ id: "r1", title: "Wake up", kind: "custom", enabled: true, time: "09:00" }]));
    expect(moved.reminders[0]).toMatchObject({ time: "09:00", lastSentAt: null });
  });

  it("keeps a delivered one-time reminder off even if the browser still shows it on", async () => {
    await subscribe();
    const reminder = { id: "r1", title: "Re-check", kind: "post-meal", enabled: true, scheduledAt: minutesFromNow(-1) };
    await sync([reminder]);
    await db.update(shezilRemindersTable).set({ lastSentAt: new Date(), enabled: false });

    const body = await schedule(sync([reminder]));
    expect(body.reminders[0].enabled).toBe(false);
  });

  it("deletes reminders left out of the sync", async () => {
    await subscribe();
    await sync([
      { id: "keep", title: "Keep", kind: "custom", enabled: true, time: "08:00" },
      { id: "drop", title: "Drop", kind: "custom", enabled: true, time: "09:00" },
    ]);
    const body = await schedule(sync([{ id: "keep", title: "Keep", kind: "custom", enabled: true, time: "08:00" }]));
    expect(body.reminders.map((r) => r.id)).toEqual(["keep"]);
  });
});
