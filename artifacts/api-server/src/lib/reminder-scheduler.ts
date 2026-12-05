import type { ReminderKind } from "@workspace/db";
import { logger } from "./logger";
import type { PushSender } from "./push-config";
import { CATCH_UP_WINDOW_MS, dueOccurrence } from "./schedule";
import {
  claimReminder,
  deleteDevice,
  disableMissedOneTimeReminders,
  listEnabledReminders,
  releaseClaim,
} from "./store";

const POLL_INTERVAL_MS = 15_000;

const NOTIFICATION_BODIES: Record<ReminderKind, string> = {
  custom: "Your scheduled Shezil reminder is due.",
  medication: "Your scheduled medication or insulin reminder is due.",
  "post-meal": "Your scheduled post-meal glucose re-check is due.",
};

export type SchedulerPassSummary = {
  checked: number;
  sent: number;
  failed: number;
  expired: number;
  removedDevices: number;
};

/** The push service reports the subscription no longer exists. */
function isGoneSubscription(error: unknown) {
  if (typeof error !== "object" || error === null || !("statusCode" in error)) return false;
  return error.statusCode === 404 || error.statusCode === 410;
}

/** Delivers every reminder that is due at `now`; safe to run concurrently with itself. */
export async function runSchedulerPass(now: Date, send: PushSender): Promise<SchedulerPassSummary> {
  const expired = await disableMissedOneTimeReminders(now);
  const candidates = await listEnabledReminders();
  const summary: SchedulerPassSummary = { checked: candidates.length, sent: 0, failed: 0, expired, removedDevices: 0 };
  const removedDevices = new Set<string>();

  for (const reminder of candidates) {
    if (removedDevices.has(reminder.deviceKey)) continue;
    const occurrence = dueOccurrence(reminder, reminder.timezone, now);
    if (!occurrence || !(await claimReminder(reminder, occurrence, now))) continue;

    const expiresAt = occurrence.getTime() + CATCH_UP_WINDOW_MS;
    const payload = {
      title: reminder.title,
      body: NOTIFICATION_BODIES[reminder.kind],
      tag: `${reminder.id}-${occurrence.toISOString()}`,
      url: "/planner",
      expiresAt,
    };
    try {
      await send(reminder, JSON.stringify(payload), Math.ceil((expiresAt - now.getTime()) / 1000));
      summary.sent += 1;
    } catch (error) {
      if (isGoneSubscription(error)) {
        await deleteDevice(reminder.deviceKey);
        removedDevices.add(reminder.deviceKey);
        summary.removedDevices += 1;
        continue;
      }
      await releaseClaim(reminder, now);
      summary.failed += 1;
      logger.warn({ err: error, reminderId: reminder.id }, "Could not deliver a scheduled reminder");
    }
  }
  return summary;
}

export function startReminderScheduler(send: PushSender): void {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const summary = await runSchedulerPass(new Date(), send);
      const eventful = summary.sent + summary.failed + summary.expired + summary.removedDevices > 0;
      logger[eventful ? "info" : "debug"](summary, "Reminder scheduler pass complete");
    } catch (error) {
      logger.error({ err: error }, "Reminder scheduler pass failed");
    } finally {
      running = false;
    }
  };
  setInterval(() => void tick(), POLL_INTERVAL_MS);
  void tick();
  logger.info({ intervalMs: POLL_INTERVAL_MS }, "Reminder scheduler started");
}
