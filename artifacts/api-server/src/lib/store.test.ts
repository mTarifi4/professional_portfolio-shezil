import { beforeEach, describe, expect, it } from "vitest";
import { deviceKeyFor, newDeviceToken, resetDatabase, seedDevice } from "../test/fixtures";
import { claimReminder, listEnabledReminders, replaceDeviceSchedule } from "./store";

const OCCURRENCE = new Date("2026-07-15T12:00:00Z");
const NOW = new Date(OCCURRENCE.getTime() + 30_000);
const TIMEZONE = "America/New_York";
const dailyReminder = { id: "r1", title: "Morning insulin", kind: "medication" as const, enabled: true, time: "08:00", scheduledAt: null };

let deviceKey: string;

beforeEach(async () => {
  await resetDatabase();
  deviceKey = deviceKeyFor(newDeviceToken());
  await seedDevice(deviceKey, TIMEZONE, [dailyReminder]);
});

describe("claimReminder", () => {
  it("lets only one of two passes holding the same snapshot deliver an occurrence", async () => {
    const [snapshot] = await listEnabledReminders();

    expect(await claimReminder(snapshot, OCCURRENCE, NOW)).toBe(true);
    expect(await claimReminder(snapshot, OCCURRENCE, NOW)).toBe(false);
  });

  it("refuses a snapshot whose schedule was changed after it was read", async () => {
    const [snapshot] = await listEnabledReminders();
    await replaceDeviceSchedule(deviceKey, TIMEZONE, [{ ...dailyReminder, time: "09:00" }]);

    expect(await claimReminder(snapshot, OCCURRENCE, NOW)).toBe(false);
  });
});
