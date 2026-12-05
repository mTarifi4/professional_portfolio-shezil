import type { Reminder } from "@workspace/db";

/**
 * How long after its scheduled time a reminder may still be delivered, e.g.
 * after a server restart. Later than this it is skipped: a stale medication
 * prompt is more confusing than a missed one.
 */
export const CATCH_UP_WINDOW_MS = 10 * 60_000;

const DAY_MS = 24 * 60 * 60_000;

type Schedule = Pick<Reminder, "time" | "scheduledAt">;

function wallClockParts(instant: number, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
  }).formatToParts(new Date(instant));
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((item) => item.type === type)?.value);
  return {
    year: part("year"),
    month: part("month"),
    day: part("day"),
    hour: part("hour"),
    minute: part("minute"),
    second: part("second"),
  };
}

/** How far the wall clock in `timeZone` is ahead of UTC at `instant`. */
function zoneOffsetMs(instant: number, timeZone: string) {
  const local = wallClockParts(instant, timeZone);
  const localAsUtc = Date.UTC(local.year, local.month - 1, local.day, local.hour, local.minute, local.second);
  return localAsUtc - Math.floor(instant / 1000) * 1000;
}

/**
 * The instant at which the wall clock in `timeZone` shows the given local
 * date and time. A time skipped by a daylight-saving jump resolves to the
 * equivalent moment after the jump; a time repeated by a fall-back resolves
 * to its first occurrence.
 */
function zonedInstant(
  date: { year: number; month: number; day: number },
  hour: number,
  minute: number,
  timeZone: string,
) {
  const wallClock = Date.UTC(date.year, date.month - 1, date.day, hour, minute);
  const offsetBefore = zoneOffsetMs(wallClock - DAY_MS, timeZone);
  const offsetAfter = zoneOffsetMs(wallClock + DAY_MS, timeZone);
  const valid = [wallClock - offsetBefore, wallClock - offsetAfter].filter(
    (instant) => zoneOffsetMs(instant, timeZone) === wallClock - instant,
  );
  return valid.length ? Math.min(...valid) : wallClock - offsetBefore;
}

/** The most recent time at or before `now` that the schedule called for, if any. */
export function latestOccurrence(schedule: Schedule, timeZone: string, now: Date): Date | null {
  if (schedule.scheduledAt) return schedule.scheduledAt <= now ? schedule.scheduledAt : null;
  if (!schedule.time) return null;

  const [hour, minute] = schedule.time.split(":").map(Number);
  const today = wallClockParts(now.getTime(), timeZone);
  const todayOccurrence = zonedInstant(today, hour, minute, timeZone);
  if (todayOccurrence <= now.getTime()) return new Date(todayOccurrence);
  return new Date(zonedInstant({ ...today, day: today.day - 1 }, hour, minute, timeZone));
}

/**
 * The occurrence a reminder should be delivered for right now, or null when
 * it is paused, not yet due, already delivered, or past the catch-up window.
 */
export function dueOccurrence(
  reminder: Pick<Reminder, "enabled" | "time" | "scheduledAt" | "lastSentAt">,
  timeZone: string,
  now: Date,
): Date | null {
  if (!reminder.enabled) return null;
  const occurrence = latestOccurrence(reminder, timeZone, now);
  if (!occurrence || now.getTime() - occurrence.getTime() > CATCH_UP_WINDOW_MS) return null;
  if (reminder.lastSentAt && reminder.lastSentAt >= occurrence) return null;
  return occurrence;
}
