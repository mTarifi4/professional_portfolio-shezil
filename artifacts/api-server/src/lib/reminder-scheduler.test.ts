import { beforeEach, describe, expect, it, vi } from "vitest";
import { db, shezilPushDevicesTable, shezilRemindersTable } from "@workspace/db";
import { deviceKeyFor, newDeviceToken, resetDatabase, seedDevice } from "../test/fixtures";
import type { PushSender } from "./push-config";
import { runSchedulerPass } from "./reminder-scheduler";
import { CATCH_UP_WINDOW_MS } from "./schedule";
import { replaceDeviceSchedule } from "./store";

// 08:00 in New York on 15 July 2026.
const DUE_AT = new Date("2026-07-15T12:00:00Z");
const NOW = new Date(DUE_AT.getTime() + 30_000);
const TIMEZONE = "America/New_York";

const dailyReminder = { id: "r1", title: "Morning insulin", kind: "medication" as const, enabled: true, time: "08:00", scheduledAt: null };

let deviceKey: string;

function pushError(statusCode: number) {
  return Object.assign(new Error(`Push service responded ${statusCode}`), { statusCode });
}

async function storedReminders() {
  return db.select().from(shezilRemindersTable);
}

beforeEach(async () => {
  await resetDatabase();
  deviceKey = deviceKeyFor(newDeviceToken());
});

describe("runSchedulerPass", () => {
  it("delivers a due reminder once and records it", async () => {
    await seedDevice(deviceKey, TIMEZONE, [dailyReminder]);
    const send = vi.fn<PushSender>().mockResolvedValue(undefined);

    expect(await runSchedulerPass(NOW, send)).toMatchObject({ sent: 1, failed: 0 });
    await runSchedulerPass(new Date(NOW.getTime() + 15_000), send);

    expect(send).toHaveBeenCalledOnce();
    const [target, payload, ttlSeconds] = send.mock.calls[0];
    expect(target).toMatchObject({ endpoint: "https://push.example.test/subscription" });
    expect(JSON.parse(payload)).toMatchObject({
      title: "Morning insulin",
      expiresAt: DUE_AT.getTime() + CATCH_UP_WINDOW_MS,
    });
    expect(ttlSeconds).toBe((CATCH_UP_WINDOW_MS - 30_000) / 1000);
    expect((await storedReminders())[0]).toMatchObject({ lastSentAt: NOW, enabled: true });
  });

  it("catches up after downtime but not after the window", async () => {
    await seedDevice(deviceKey, TIMEZONE, [dailyReminder]);
    const send = vi.fn<PushSender>().mockResolvedValue(undefined);

    await runSchedulerPass(new Date(DUE_AT.getTime() + CATCH_UP_WINDOW_MS + 1), send);
    expect(send).not.toHaveBeenCalled();

    await runSchedulerPass(new Date(DUE_AT.getTime() + 9 * 60_000), send);
    expect(send).toHaveBeenCalledOnce();
  });

  it("retries a delivery that failed temporarily", async () => {
    await seedDevice(deviceKey, TIMEZONE, [dailyReminder]);
    const send = vi.fn<PushSender>().mockRejectedValueOnce(pushError(503)).mockResolvedValue(undefined);

    expect(await runSchedulerPass(NOW, send)).toMatchObject({ sent: 0, failed: 1 });
    expect((await storedReminders())[0].lastSentAt).toBeNull();

    expect(await runSchedulerPass(new Date(NOW.getTime() + 15_000), send)).toMatchObject({ sent: 1 });
  });

  it("removes a device whose subscription has expired", async () => {
    await seedDevice(deviceKey, TIMEZONE, [dailyReminder, { ...dailyReminder, id: "r2" }]);
    const send = vi.fn<PushSender>().mockRejectedValue(pushError(410));

    expect(await runSchedulerPass(NOW, send)).toMatchObject({ removedDevices: 1 });
    expect(send).toHaveBeenCalledOnce();
    expect(await db.select().from(shezilPushDevicesTable)).toEqual([]);
  });

  it("delivers a one-time reminder once and switches it off, and expires missed ones", async () => {
    await seedDevice(deviceKey, TIMEZONE, [
      { id: "due", title: "Re-check", kind: "post-meal", enabled: true, time: null, scheduledAt: DUE_AT },
      {
        id: "missed",
        title: "Old re-check",
        kind: "post-meal",
        enabled: true,
        time: null,
        scheduledAt: new Date(NOW.getTime() - CATCH_UP_WINDOW_MS - 1),
      },
    ]);
    const send = vi.fn<PushSender>().mockResolvedValue(undefined);

    expect(await runSchedulerPass(NOW, send)).toMatchObject({ sent: 1, expired: 1 });
    const byId = Object.fromEntries((await storedReminders()).map((reminder) => [reminder.id, reminder]));
    expect(byId.due).toMatchObject({ enabled: false, lastSentAt: NOW });
    expect(byId.missed).toMatchObject({ enabled: false, lastSentAt: null });
  });

  it("keeps a delivery recorded when the browser re-syncs an unchanged schedule", async () => {
    await seedDevice(deviceKey, TIMEZONE, [dailyReminder]);
    await runSchedulerPass(NOW, vi.fn<PushSender>().mockResolvedValue(undefined));

    await replaceDeviceSchedule(deviceKey, TIMEZONE, [{ ...dailyReminder, title: "Renamed" }]);
    const send = vi.fn<PushSender>().mockResolvedValue(undefined);
    await runSchedulerPass(new Date(NOW.getTime() + 15_000), send);

    expect(send).not.toHaveBeenCalled();
  });
});
