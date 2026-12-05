import { and, asc, eq, isNotNull, isNull, lt, notInArray, or, sql } from "drizzle-orm";
import {
  db,
  shezilPushDevicesTable as devices,
  shezilRemindersTable as reminders,
  type Reminder,
} from "@workspace/db";
import type { PushTarget } from "./push-config";
import { CATCH_UP_WINDOW_MS } from "./schedule";

export type ReminderInput = Pick<Reminder, "id" | "title" | "kind" | "enabled" | "time" | "scheduledAt">;
export type DeviceSchedule = { timezone: string; reminders: Reminder[] };
export type ScheduledReminder = Reminder & PushTarget & { timezone: string };

/** True when the stored row still has the schedule of the incoming (`excluded`) row. */
const scheduleUnchanged = sql`(${reminders.kind}, ${reminders.time}, ${reminders.scheduledAt})
  IS NOT DISTINCT FROM (excluded.kind, excluded.time, excluded.scheduled_at)`;

export async function upsertDevice(deviceKey: string, target: PushTarget): Promise<void> {
  await db
    .insert(devices)
    .values({ deviceKey, ...target })
    .onConflictDoUpdate({ target: devices.deviceKey, set: { ...target, updatedAt: new Date() } });
}

export async function deleteDevice(deviceKey: string): Promise<void> {
  await db.delete(devices).where(eq(devices.deviceKey, deviceKey));
}

export async function findDeviceSchedule(deviceKey: string): Promise<DeviceSchedule | null> {
  const [device] = await db
    .select({ timezone: devices.timezone })
    .from(devices)
    .where(eq(devices.deviceKey, deviceKey));
  if (!device) return null;
  const rows = await db
    .select()
    .from(reminders)
    .where(eq(reminders.deviceKey, deviceKey))
    .orderBy(asc(reminders.id));
  return { timezone: device.timezone, reminders: rows };
}

/**
 * Makes `inputs` the device's complete reminder list. Delivery history is kept
 * for reminders whose schedule is unchanged, so an unrelated edit never causes
 * a repeat notification, and one-time reminders that already fired stay off.
 * Each row is resolved against its current stored state in a single statement,
 * so a concurrent scheduler claim is never overwritten.
 */
export async function replaceDeviceSchedule(
  deviceKey: string,
  timezone: string,
  inputs: ReminderInput[],
): Promise<DeviceSchedule | null> {
  const found = await db.transaction(async (tx) => {
    const [device] = await tx
      .update(devices)
      .set({ timezone, updatedAt: new Date() })
      .where(eq(devices.deviceKey, deviceKey))
      .returning({ deviceKey: devices.deviceKey });
    if (!device) return false;

    await tx.delete(reminders).where(
      and(eq(reminders.deviceKey, deviceKey), notInArray(reminders.id, inputs.map((input) => input.id))),
    );
    if (inputs.length) {
      await tx
        .insert(reminders)
        .values(inputs.map((input) => ({ ...input, deviceKey })))
        .onConflictDoUpdate({
          target: [reminders.deviceKey, reminders.id],
          set: {
            title: sql`excluded.title`,
            kind: sql`excluded.kind`,
            time: sql`excluded.time`,
            scheduledAt: sql`excluded.scheduled_at`,
            lastSentAt: sql`CASE WHEN ${scheduleUnchanged} THEN ${reminders.lastSentAt} END`,
            enabled: sql`excluded.enabled AND NOT (
              excluded.scheduled_at IS NOT NULL AND ${scheduleUnchanged} AND ${reminders.lastSentAt} IS NOT NULL
            )`,
          },
        });
    }
    return true;
  });
  return found ? findDeviceSchedule(deviceKey) : null;
}

export async function listEnabledReminders(): Promise<ScheduledReminder[]> {
  return db
    .select({
      deviceKey: reminders.deviceKey,
      id: reminders.id,
      title: reminders.title,
      kind: reminders.kind,
      enabled: reminders.enabled,
      time: reminders.time,
      scheduledAt: reminders.scheduledAt,
      lastSentAt: reminders.lastSentAt,
      timezone: devices.timezone,
      endpoint: devices.endpoint,
      p256dh: devices.p256dh,
      auth: devices.auth,
    })
    .from(reminders)
    .innerJoin(devices, eq(devices.deviceKey, reminders.deviceKey))
    .where(eq(reminders.enabled, true));
}

/**
 * Atomically records that `occurrence` of a reminder is being delivered.
 * Returns false when another pass already claimed it or the schedule changed
 * since `reminder` was read, so each occurrence is sent at most once.
 */
export async function claimReminder(reminder: Reminder, occurrence: Date, now: Date): Promise<boolean> {
  const claimed = await db
    .update(reminders)
    .set({ lastSentAt: now, enabled: reminder.scheduledAt === null })
    .where(
      and(
        eq(reminders.deviceKey, reminder.deviceKey),
        eq(reminders.id, reminder.id),
        eq(reminders.enabled, true),
        eq(reminders.kind, reminder.kind),
        sql`${reminders.time} IS NOT DISTINCT FROM ${reminder.time}`,
        sql`${reminders.scheduledAt} IS NOT DISTINCT FROM ${reminder.scheduledAt}`,
        or(isNull(reminders.lastSentAt), lt(reminders.lastSentAt, occurrence)),
      ),
    )
    .returning({ id: reminders.id });
  return claimed.length > 0;
}

/** Undoes a claim after a failed delivery so the next pass retries within the catch-up window. */
export async function releaseClaim(reminder: Reminder, claimedAt: Date): Promise<void> {
  await db
    .update(reminders)
    .set({ lastSentAt: reminder.lastSentAt, enabled: true })
    .where(
      and(
        eq(reminders.deviceKey, reminder.deviceKey),
        eq(reminders.id, reminder.id),
        eq(reminders.lastSentAt, claimedAt),
      ),
    );
}

/** Switches off one-time reminders whose catch-up window passed without a delivery. */
export async function disableMissedOneTimeReminders(now: Date): Promise<number> {
  const missed = await db
    .update(reminders)
    .set({ enabled: false })
    .where(
      and(
        eq(reminders.enabled, true),
        isNotNull(reminders.scheduledAt),
        isNull(reminders.lastSentAt),
        lt(reminders.scheduledAt, new Date(now.getTime() - CATCH_UP_WINDOW_MS)),
      ),
    )
    .returning({ id: reminders.id });
  return missed.length;
}
