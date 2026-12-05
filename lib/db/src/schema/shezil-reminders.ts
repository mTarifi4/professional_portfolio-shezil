import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
} from "drizzle-orm/pg-core";
import { shezilPushDevicesTable } from "./shezil-push-devices";

export const reminderKindEnum = pgEnum("shezil_reminder_kind", [
  "custom",
  "medication",
  "post-meal",
]);

/**
 * A reminder repeats daily at `time` (HH:MM in the device's timezone) or fires
 * once at `scheduledAt`; exactly one of the two is set.
 */
export const shezilRemindersTable = pgTable(
  "shezil_reminders",
  {
    deviceKey: text("device_key")
      .notNull()
      .references(() => shezilPushDevicesTable.deviceKey, { onDelete: "cascade" }),
    id: text("id").notNull(),
    title: text("title").notNull(),
    kind: reminderKindEnum("kind").notNull(),
    enabled: boolean("enabled").notNull(),
    time: text("time"),
    scheduledAt: timestamp("scheduled_at", { withTimezone: true }),
    lastSentAt: timestamp("last_sent_at", { withTimezone: true }),
  },
  (table) => [
    primaryKey({ columns: [table.deviceKey, table.id] }),
    check(
      "shezil_reminders_single_schedule",
      sql`(${table.time} IS NULL) <> (${table.scheduledAt} IS NULL)`,
    ),
    check(
      "shezil_reminders_post_meal_is_one_time",
      sql`${table.kind} <> 'post-meal' OR ${table.scheduledAt} IS NOT NULL`,
    ),
  ],
);

export type Reminder = typeof shezilRemindersTable.$inferSelect;
export type ReminderKind = Reminder["kind"];
