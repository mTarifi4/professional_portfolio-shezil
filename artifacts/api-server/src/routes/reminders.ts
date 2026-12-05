import { Router, type IRouter } from "express";
import {
  GetDeviceRemindersHeader,
  GetDeviceRemindersResponse,
  SyncDeviceRemindersBody,
  SyncDeviceRemindersHeader,
  SyncDeviceRemindersResponse,
} from "@workspace/api-zod";
import type { z } from "zod";
import { readDeviceKey } from "../lib/device-token";
import { CATCH_UP_WINDOW_MS } from "../lib/schedule";
import { findDeviceSchedule, replaceDeviceSchedule, type DeviceSchedule, type ReminderInput } from "../lib/store";

type ReminderBody = z.infer<typeof SyncDeviceRemindersBody>["reminders"][number];

const router: IRouter = Router();

function isValidTimeZone(timezone: string) {
  try {
    new Intl.DateTimeFormat("en", { timeZone: timezone });
    return true;
  } catch {
    return false;
  }
}

/** Explains why a reminder list cannot be stored, or returns null when it can. */
function scheduleProblem(reminders: ReminderBody[]): string | null {
  if (new Set(reminders.map((reminder) => reminder.id)).size !== reminders.length) {
    return "Reminder ids must be unique.";
  }
  const invalid = reminders.some((reminder) =>
    reminder.kind === "post-meal"
      ? !reminder.scheduledAt || reminder.time
      : Boolean(reminder.scheduledAt) === Boolean(reminder.time),
  );
  return invalid ? "Each reminder needs either a daily time or a one-time date, not both." : null;
}

/** One-time reminders whose catch-up window has already passed are stored switched off. */
function toReminderInput(reminder: ReminderBody, now: Date): ReminderInput {
  const scheduledAt = reminder.scheduledAt ?? null;
  const missed = scheduledAt !== null && now.getTime() - scheduledAt.getTime() > CATCH_UP_WINDOW_MS;
  return {
    id: reminder.id,
    title: reminder.title,
    kind: reminder.kind,
    enabled: reminder.enabled && !missed,
    time: reminder.time ?? null,
    scheduledAt,
  };
}

function serializeSchedule(schedule: DeviceSchedule) {
  return {
    timezone: schedule.timezone,
    reminders: schedule.reminders.map((reminder) => ({
      id: reminder.id,
      title: reminder.title,
      kind: reminder.kind,
      enabled: reminder.enabled,
      time: reminder.time,
      scheduledAt: reminder.scheduledAt?.toISOString() ?? null,
      lastSentAt: reminder.lastSentAt?.toISOString() ?? null,
    })),
  };
}

const NOT_SUBSCRIBED = { error: "This device has no active push subscription." };

router.get("/reminders", async (req, res): Promise<void> => {
  const deviceKey = readDeviceKey(req, GetDeviceRemindersHeader);
  if (!deviceKey) {
    res.status(400).json({ error: "A valid device token is required." });
    return;
  }
  const schedule = await findDeviceSchedule(deviceKey);
  if (!schedule) {
    res.status(404).json(NOT_SUBSCRIBED);
    return;
  }
  res.json(GetDeviceRemindersResponse.parse(serializeSchedule(schedule)));
});

router.put("/reminders", async (req, res): Promise<void> => {
  const deviceKey = readDeviceKey(req, SyncDeviceRemindersHeader);
  if (!deviceKey) {
    res.status(400).json({ error: "A valid device token is required." });
    return;
  }
  const body = SyncDeviceRemindersBody.safeParse(req.body);
  if (!body.success || !isValidTimeZone(body.data.timezone)) {
    res.status(400).json({ error: "A valid timezone and reminder schedule are required." });
    return;
  }
  const problem = scheduleProblem(body.data.reminders);
  if (problem) {
    res.status(400).json({ error: problem });
    return;
  }
  const now = new Date();
  const schedule = await replaceDeviceSchedule(
    deviceKey,
    body.data.timezone,
    body.data.reminders.map((reminder) => toReminderInput(reminder, now)),
  );
  if (!schedule) {
    res.status(404).json(NOT_SUBSCRIBED);
    return;
  }
  res.json(SyncDeviceRemindersResponse.parse(serializeSchedule(schedule)));
});

export default router;
