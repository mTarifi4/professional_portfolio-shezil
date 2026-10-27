import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import {
  db,
  shezilPushDevicesTable,
  type StoredReminder,
} from "@workspace/db";
import { logger } from "./logger";
import { configureWebPush, webPush } from "./push-config";

const POLL_INTERVAL_MS = 15_000;
const PUSH_TTL_SECONDS = 180;
const ONE_TIME_EXPIRY_MS = PUSH_TTL_SECONDS * 1000;
let timer: NodeJS.Timeout | undefined;
let running = false;

function timeZoneParts(date: Date, timezone: string) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return {
    day: `${get("year")}-${get("month")}-${get("day")}`,
    time: `${get("hour")}:${get("minute")}`,
  };
}

function deviceTokenHash(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

function isDue(reminder: StoredReminder, now: Date, timezone: string) {
  if (!reminder.enabled) return false;
  if (reminder.kind === "post-meal") {
    return Boolean(
      reminder.scheduledAt &&
        !reminder.lastSentAt &&
        new Date(reminder.scheduledAt).getTime() <= now.getTime(),
    );
  }
  if (!reminder.time) return false;
  const local = timeZoneParts(now, timezone);
  const lastSentDay = reminder.lastSentAt
    ? timeZoneParts(new Date(reminder.lastSentAt), timezone).day
    : null;
  return reminder.time === local.time && lastSentDay !== local.day;
}

async function runSchedulerPass() {
  if (running) return;
  running = true;
  try {
    configureWebPush();
    const devices = await db.select().from(shezilPushDevicesTable);
    const now = new Date();

    for (const device of devices) {
      let local: ReturnType<typeof timeZoneParts>;
      try {
        local = timeZoneParts(now, device.timezone);
      } catch {
        logger.warn({ deviceKey: deviceTokenHash(device.deviceKey) }, "Skipping reminders with an invalid timezone");
        continue;
      }
      let reminders = [...device.reminders];
      for (const reminder of reminders) {
        const scheduledAt = reminder.scheduledAt ? new Date(reminder.scheduledAt).getTime() : null;
        if (
          reminder.enabled &&
          scheduledAt !== null &&
          now.getTime() - scheduledAt > ONE_TIME_EXPIRY_MS &&
          !reminder.lastSentAt
        ) {
          reminders = reminders.map((item) =>
            item.id === reminder.id ? { ...item, enabled: false } : item,
          );
          await db
            .update(shezilPushDevicesTable)
            .set({ reminders, updatedAt: new Date() })
            .where(eq(shezilPushDevicesTable.deviceKey, device.deviceKey));
          continue;
        }
        if (!isDue(reminder, now, device.timezone)) continue;
        const payload = {
          title: reminder.title,
          body:
            reminder.kind === "post-meal"
              ? "Your scheduled post-meal glucose re-check is due."
              : reminder.kind === "medication"
                ? "Your scheduled medication or insulin reminder is due."
                : "Your scheduled Shezil reminder is due.",
          tag: `${reminder.id}-${local.day}`,
          url: "/planner",
          expiresAt: now.getTime() + PUSH_TTL_SECONDS * 1000,
        };
        try {
          await webPush.sendNotification(
            {
              endpoint: device.endpoint,
              keys: { p256dh: device.p256dh, auth: device.auth },
            },
            JSON.stringify(payload),
            { TTL: PUSH_TTL_SECONDS },
          );
          const sentAt = now.toISOString();
          reminders = reminders.map((item) =>
            item.id === reminder.id
              ? {
                  ...item,
                  lastSentAt: sentAt,
                  enabled: item.kind === "post-meal" ? false : item.enabled,
                }
              : item,
          );
          await db
            .update(shezilPushDevicesTable)
            .set({ reminders, updatedAt: new Date() })
            .where(eq(shezilPushDevicesTable.deviceKey, device.deviceKey));
        } catch (error) {
          const statusCode =
            typeof error === "object" && error !== null && "statusCode" in error
              ? Number(error.statusCode)
              : undefined;
          if (statusCode === 404 || statusCode === 410) {
            await db
              .delete(shezilPushDevicesTable)
              .where(eq(shezilPushDevicesTable.deviceKey, device.deviceKey));
            logger.info(
              { deviceKey: deviceTokenHash(device.deviceKey), statusCode },
              "Removed an expired browser push subscription",
            );
            break;
          }
          logger.warn(
            { err: error, reminderId: reminder.id },
            "Could not deliver a scheduled browser notification",
          );
        }
      }
    }
  } catch (error) {
    logger.error({ err: error }, "Reminder scheduler pass failed");
  } finally {
    running = false;
  }
}

export function startReminderScheduler() {
  if (timer) return;
  if (!process.env.SESSION_SECRET) {
    logger.warn("Web Push scheduler is disabled because SESSION_SECRET is not configured");
    return;
  }
  timer = setInterval(() => void runSchedulerPass(), POLL_INTERVAL_MS);
  timer.unref();
  void runSchedulerPass();
  logger.info({ intervalMs: POLL_INTERVAL_MS }, "Web Push reminder scheduler started");
}

export function hashDeviceToken(token: string) {
  return deviceTokenHash(token);
}
